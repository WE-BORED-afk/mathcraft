import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

import sympy as sp
from sympy import (
    Abs,
    Add,
    E,
    Eq,
    Ge,
    Gt,
    I,
    Integral,
    Le,
    Limit,
    Matrix,
    Mul,
    Ne,
    Number,
    Poly,
    Pow,
    Rational,
    S,
    Sum,
    Symbol,
    acos,
    acosh,
    acot,
    acoth,
    acsc,
    acsch,
    asec,
    asech,
    asin,
    asinh,
    atan,
    atanh,
    binomial,
    cos,
    cosh,
    cot,
    coth,
    csc,
    csch,
    diff,
    exp,
    expand,
    factor,
    factorial,
    integrate,
    latex as sp_latex,
    limit as sp_limit,
    linsolve,
    log,
    oo,
    pi,
    root as sp_root,
    sec,
    sech,
    simplify,
    sin,
    sinh,
    solve,
    solveset,
    sqrt,
    summation,
    tan,
    tanh,
)

DOMAIN_LABELS_TH = {
    "arithmetic": "เลขคณิตและพื้นฐาน",
    "algebra": "พีชคณิตและสมการ",
    "trig_log": "ตรีโกณมิติและลอการิทึม",
    "calculus": "แคลคูลัส",
    "graphing": "กราฟ 2 มิติ",
    "matrix_vector": "เมทริกซ์และเวกเตอร์",
}


# ---------------------------------------------------------------------------
# 1. Pure-Python LaTeX Normalization & Recursive-Descent Parser
# ---------------------------------------------------------------------------

def normalize_latex(raw: str) -> str:
    s = raw.strip()
    if not s:
        return ""
    s = re.sub(r"\\placeholder\{[^}]*\}", "", s)
    # Convert mixed fractions like 1\:\frac{2}{3} into ((1)+\frac{2}{3}) before stripping \:
    s = re.sub(r"(\d+)\s*\\:\s*\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}", r"((\1)+\\frac{\2}{\3})", s)
    s = re.sub(r"\\[,;:!]", " ", s)
    s = re.sub(r"\\left\s*", "", s)
    s = re.sub(r"\\right\s*", "", s)
    s = s.replace("\\differentialD", "d")
    s = s.replace("\\mathrm{d}", "d")
    s = s.replace("\\exponentialE", "e")
    s = s.replace("\\imaginaryI", "i")
    s = s.replace("\u2212", "-")
    s = s.replace("\u00d7", "\\times ")
    s = s.replace("\u00f7", "\\div ")
    s = re.sub(r"\\operatorname\{([^}]+)\}", r"\\\1", s)
    s = re.sub(r"\\text\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def read_braced(s: str, idx: int) -> Tuple[str, int]:
    """Read {...} starting at idx (must point to '{'). Returns (inner, next_idx)."""
    if idx >= len(s) or s[idx] != "{":
        raise ValueError("คาดหวังวงเล็บปีกกา '{'")
    depth = 0
    for j in range(idx, len(s)):
        if s[j] == "{":
            depth += 1
        elif s[j] == "}":
            depth -= 1
            if depth == 0:
                return s[idx + 1 : j], j + 1
    raise ValueError("วงเล็บปีกกา '{...}' ไม่สมดุล")


def read_group_or_atom(s: str, idx: int) -> Tuple[str, int]:
    while idx < len(s) and s[idx] == " ":
        idx += 1
    if idx >= len(s):
        return "", idx
    if s[idx] == "{":
        return read_braced(s, idx)
    if s[idx] == "(":
        depth = 0
        for j in range(idx, len(s)):
            if s[j] == "(":
                depth += 1
            elif s[j] == ")":
                depth -= 1
                if depth == 0:
                    return s[idx + 1 : j], j + 1
        raise ValueError("วงเล็บ '(...)' ไม่สมดุล")
    # Single token
    return s[idx], idx + 1


class Token:
    def __init__(self, kind: str, value: str):
        self.kind = kind
        self.value = value

    def __repr__(self) -> str:
        return f"Token({self.kind}, {self.value!r})"


FUNC_CMDS = {
    "sin", "cos", "tan", "csc", "sec", "cot",
    "arcsin", "arccos", "arctan", "arccot", "arcsec", "arccsc",
    "asin", "acos", "atan", "acot", "asec", "acsc",
    "sinh", "cosh", "tanh", "coth", "sech", "csch",
    "arsinh", "arcosh", "artanh", "asinh", "acosh", "atanh",
    "arcoth", "acoth", "arsech", "asech", "arcsch", "acsch",
    "ln", "log", "exp", "sqrt", "abs", "det",
}


def tokenize_latex(s: str) -> List[Token]:
    tokens: List[Token] = []
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch.isspace():
            i += 1
            continue

        # Matrix environment \begin{pmatrix}...\end{pmatrix}
        if s.startswith("\\begin{", i):
            env, after_env = read_braced(s, i + 6)
            end_tag = f"\\end{{{env}}}"
            end_idx = s.find(end_tag, after_env)
            if end_idx == -1:
                raise ValueError(f"ไม่พบ {end_tag}")
            body = s[after_env:end_idx]
            tokens.append(Token("ENV", f"{env}::{body}"))
            i = end_idx + len(end_tag)
            continue

        # Numbers
        if ch.isdigit() or (ch == "." and i + 1 < n and s[i + 1].isdigit()):
            j = i
            has_dot = False
            while j < n and (s[j].isdigit() or (s[j] == "." and not has_dot)):
                if s[j] == ".":
                    has_dot = True
                j += 1
            tokens.append(Token("NUM", s[i:j]))
            i = j
            continue

        # Backslash commands
        if ch == "\\":
            j = i + 1
            if j < n and s[j] == "%":
                tokens.append(Token("OP", "%"))
                i = j + 1
                continue
            if j < n and s[j] in ("{", "}", "|"):
                tokens.append(Token("SYM", "\\" + s[j]))
                i = j + 1
                continue
            while j < n and s[j].isalpha():
                j += 1
            cmd = s[i + 1 : j]
            if not cmd:
                i += 1
                continue
            if cmd in ("cdot", "times"):
                tokens.append(Token("OP", "*"))
            elif cmd == "div":
                tokens.append(Token("OP", "/"))
            elif cmd in ("le", "leq"):
                tokens.append(Token("REL", "<="))
            elif cmd in ("ge", "geq"):
                tokens.append(Token("REL", ">="))
            elif cmd in ("neq", "ne"):
                tokens.append(Token("REL", "!="))
            elif cmd == "to":
                tokens.append(Token("TO", "->"))
            elif cmd == "infty":
                tokens.append(Token("CONST", "oo"))
            elif cmd == "pi":
                tokens.append(Token("CONST", "pi"))
            elif cmd == "circ":
                tokens.append(Token("CONST", "deg"))
            elif cmd in ("frac", "dfrac", "tfrac"):
                tokens.append(Token("CMD", "frac"))
            elif cmd == "binom":
                tokens.append(Token("CMD", "binom"))
            elif cmd == "vec":
                tokens.append(Token("CMD", "vec"))
            elif cmd in ("int", "lim", "sum"):
                tokens.append(Token("CALC", cmd))
            elif cmd in ("top",):
                tokens.append(Token("IDENT", "T"))
            elif cmd in FUNC_CMDS:
                tokens.append(Token("FUNC", cmd))
            else:
                # Unknown command treat as identifier or skip formatting
                tokens.append(Token("IDENT", cmd))
            i = j
            continue

        # Two-char relations
        if s.startswith("<=", i) or s.startswith(">=", i) or s.startswith("!=", i):
            tokens.append(Token("REL", s[i : i + 2]))
            i += 2
            continue

        if ch in ("=", "<", ">"):
            tokens.append(Token("REL", ch))
            i += 1
            continue

        if ch in ("+", "-", "*", "/", "^", "_", "!", "%", ",", ";"):
            tokens.append(Token("OP", ch))
            i += 1
            continue

        if ch in ("(", ")", "{", "}", "[", "]", "|"):
            tokens.append(Token("DELIM", ch))
            i += 1
            continue

        if ch.isalpha():
            # Check multi-letter function words typed directly e.g. sin(x)
            matched_word = None
            for word in sorted(FUNC_CMDS, key=len, reverse=True):
                if s.startswith(word, i):
                    after = i + len(word)
                    if after >= n or not s[after].isalpha():
                        matched_word = word
                        break
            if matched_word:
                tokens.append(Token("FUNC", matched_word))
                i += len(matched_word)
                continue
            tokens.append(Token("IDENT", ch))
            i += 1
            continue

        i += 1

    return tokens


class LatexParser:
    def __init__(self, tokens: List[Token], angle_mode: str = "RAD"):
        self.tokens = tokens
        self.pos = 0
        self.angle_mode = angle_mode
        self.used_trig_or_log = False
        self.used_matrix = False
        self.used_calculus = False

    def peek(self, offset: int = 0) -> Optional[Token]:
        idx = self.pos + offset
        return self.tokens[idx] if 0 <= idx < len(self.tokens) else None

    def consume(self) -> Token:
        tok = self.tokens[self.pos]
        self.pos += 1
        return tok

    def match(self, kind: str, value: Optional[str] = None) -> bool:
        tok = self.peek()
        if not tok or tok.kind != kind:
            return False
        if value is not None and tok.value != value:
            return False
        self.pos += 1
        return True

    def parse_expression(self) -> Any:
        return self.parse_add_sub()

    def parse_add_sub(self) -> Any:
        left = self.parse_mul_div()
        while True:
            tok = self.peek()
            if tok and tok.kind == "OP" and tok.value in ("+", "-"):
                op = self.consume().value
                right = self.parse_mul_div()
                left = left + right if op == "+" else left - right
            else:
                break
        return left

    def _starts_implicit_factor(self) -> bool:
        tok = self.peek()
        if not tok:
            return False
        if tok.kind in ("NUM", "IDENT", "CONST", "FUNC", "CMD", "CALC", "ENV"):
            return True
        if tok.kind == "DELIM" and tok.value in ("(", "{", "["):
            return True
        return False

    def parse_mul_div(self) -> Any:
        left = self.parse_unary()
        while True:
            tok = self.peek()
            if tok and tok.kind == "OP" and tok.value in ("*", "/"):
                op = self.consume().value
                right = self.parse_unary()
                if op == "*":
                    left = self._apply_mul(left, right)
                else:
                    if isinstance(left, Matrix) or isinstance(right, Matrix):
                        raise ValueError("ไม่สามารถหารด้วยเมทริกซ์โดยตรงได้")
                    left = left / right
            elif self._starts_implicit_factor():
                # Do not swallow dx in integral if trailing
                if self._looks_like_dx():
                    break
                right = self.parse_unary()
                left = self._apply_mul(left, right)
            else:
                break
        return left

    def _looks_like_dx(self) -> bool:
        t0 = self.peek(0)
        t1 = self.peek(1)
        return (
            t0 is not None
            and t1 is not None
            and t0.kind == "IDENT"
            and t0.value == "d"
            and t1.kind == "IDENT"
        )

    def _apply_mul(self, left: Any, right: Any) -> Any:
        if isinstance(left, Matrix) and isinstance(right, Matrix):
            # Vector dot product if both are column/row vectors with matching shape and caller used *
            if left.shape == right.shape and (left.cols == 1 or left.rows == 1):
                if left.rows == right.rows and left.cols == 1:
                    return left.dot(right)
                if left.rows == 1 and right.rows == 1:
                    return left.dot(right)
            return left * right
        return left * right

    def parse_unary(self) -> Any:
        tok = self.peek()
        if tok and tok.kind == "OP" and tok.value in ("+", "-"):
            op = self.consume().value
            val = self.parse_unary()
            return val if op == "+" else -val
        return self.parse_postfix()

    def parse_postfix(self) -> Any:
        base = self.parse_power()
        while True:
            tok = self.peek()
            if tok and tok.kind == "OP" and tok.value == "!":
                self.consume()
                base = factorial(base)
            elif tok and tok.kind == "OP" and tok.value == "%":
                self.consume()
                base = base / 100
            else:
                break
        return base

    def parse_power(self) -> Any:
        base = self.parse_primary()
        if self.match("OP", "^"):
            # Handle A^{-1} and A^{T} for matrices
            if isinstance(base, Matrix):
                exp_tok = self.peek()
                if exp_tok and exp_tok.kind == "DELIM" and exp_tok.value == "{":
                    self.consume()
                    inner_t0 = self.peek(0)
                    inner_t1 = self.peek(1)
                    if inner_t0 and inner_t0.kind == "IDENT" and inner_t0.value == "T" and self.match_ahead(1, "DELIM", "}"):
                        self.consume()
                        self.consume()
                        return base.T
                    if (
                        inner_t0
                        and inner_t0.kind == "OP"
                        and inner_t0.value == "-"
                        and inner_t1
                        and inner_t1.kind == "NUM"
                        and inner_t1.value == "1"
                        and self.match_ahead(2, "DELIM", "}")
                    ):
                        self.consume()
                        self.consume()
                        self.consume()
                        if base.rows != base.cols:
                            raise ValueError("เมทริกซ์ที่จะหาอินเวอร์สต้องเป็นเมทริกซ์จัตุรัส")
                        if base.det() == 0:
                            raise ValueError("เมทริกซ์นี้เป็นเอกฐาน (det = 0) จึงไม่มีอินเวอร์ส")
                        return base.inv()
                    # General exponent inside braces
                    exp_val = self.parse_expression()
                    if not self.match("DELIM", "}"):
                        raise ValueError("ขาด '}' ในเลขชี้กำลัง")
                    return base ** exp_val
                exp_val = self.parse_unary()
                return base ** exp_val

            if self.match("DELIM", "{"):
                if self.match_ahead(0, "CONST", "deg") and self.match_ahead(1, "DELIM", "}"):
                    self.consume()
                    self.consume()
                    return base if self.angle_mode == "DEG" else base * pi / 180
                exp_val = self.parse_expression()
                if not self.match("DELIM", "}"):
                    raise ValueError("ขาด '}' ในเลขชี้กำลัง")
            else:
                if self.match("CONST", "deg"):
                    return base if self.angle_mode == "DEG" else base * pi / 180
                exp_val = self.parse_unary()
            return base ** exp_val
        return base

    def match_ahead(self, offset: int, kind: str, value: str) -> bool:
        t = self.peek(offset)
        return t is not None and t.kind == kind and t.value == value

    def parse_braced_or_single_expr(self) -> Any:
        if self.match("DELIM", "{"):
            val = self.parse_expression()
            if not self.match("DELIM", "}"):
                raise ValueError("ขาด '}'")
            return val
        if self.match("DELIM", "("):
            val = self.parse_expression()
            if not self.match("DELIM", ")"):
                raise ValueError("ขาด ')'")
            return val
        return self.parse_primary()

    def parse_primary(self) -> Any:
        tok = self.peek()
        if not tok:
            raise ValueError("นิพจน์ไม่สมบูรณ์")

        if tok.kind == "NUM":
            self.consume()
            if "." in tok.value:
                return Rational(tok.value)
            return sp.Integer(int(tok.value))

        if tok.kind == "CONST":
            self.consume()
            if tok.value == "pi":
                return pi
            if tok.value == "oo":
                return oo

        if tok.kind == "ENV":
            self.consume()
            env_name, body = tok.value.split("::", 1)
            if env_name in ("pmatrix", "bmatrix", "vmatrix", "matrix"):
                self.used_matrix = True
                mat = self._parse_matrix_body(body)
                if env_name == "vmatrix":
                    return mat.det()
                return mat
            raise ValueError(f"ไม่รองรับสภาพแวดล้อม \\begin{{{env_name}}}")

        if tok.kind == "CMD":
            cmd = self.consume().value
            if cmd == "frac":
                # Check derivative \frac{d}{dx}(...) or \frac{d^n}{dx^n}(...)
                if self._try_check_derivative_frac():
                    self.used_calculus = True
                    return self._parse_derivative_after_frac()
                num = self.parse_braced_or_single_expr()
                den = self.parse_braced_or_single_expr()
                return num / den
            if cmd == "binom":
                n_val = self.parse_braced_or_single_expr()
                k_val = self.parse_braced_or_single_expr()
                return binomial(n_val, k_val)
            if cmd == "vec":
                inner = self.parse_braced_or_single_expr()
                return inner

        if tok.kind == "CALC":
            self.used_calculus = True
            calc_cmd = self.consume().value
            if calc_cmd == "int":
                return self._parse_integral()
            if calc_cmd == "lim":
                return self._parse_limit()
            if calc_cmd == "sum":
                return self._parse_sum()

        if tok.kind == "FUNC":
            return self._parse_function()

        if tok.kind == "IDENT":
            name = self.consume().value
            if name == "e":
                return E
            if name == "i":
                return I
            return Symbol(name, real=True)

        if tok.kind == "DELIM":
            if tok.value == "(":
                self.consume()
                expr = self.parse_expression()
                if not self.match("DELIM", ")"):
                    raise ValueError("วงเล็บ '(' ไม่มี ')' ปิด")
                return expr
            if tok.value == "[":
                self.consume()
                expr = self.parse_expression()
                if not self.match("DELIM", "]"):
                    raise ValueError("วงเล็บ '[' ไม่มี ']' ปิด")
                return expr
            if tok.value == "{":
                self.consume()
                expr = self.parse_expression()
                if not self.match("DELIM", "}"):
                    raise ValueError("วงเล็บ '{' ไม่มี '}' ปิด")
                return expr
            if tok.value == "|":
                self.consume()
                expr = self.parse_expression()
                if not self.match("DELIM", "|"):
                    raise ValueError("เครื่องหมายค่าสัมบูรณ์ '|' ไม่ครบคู่")
                return Abs(expr)

        raise ValueError(f"ไม่เข้าใจสัญลักษณ์ '{tok.value}'")

    def _parse_matrix_body(self, body: str) -> Matrix:
        rows_raw = [r.strip() for r in re.split(r"\\\\", body) if r.strip()]
        if not rows_raw:
            raise ValueError("เมทริกซ์ว่างเปล่า")
        matrix_rows = []
        col_count = None
        for r in rows_raw:
            cells_raw = [c.strip() for c in r.split("&")]
            if col_count is None:
                col_count = len(cells_raw)
            elif len(cells_raw) != col_count:
                raise ValueError("จำนวนคอลัมน์ในแต่ละแถวของเมทริกซ์ไม่เท่ากัน")
            row_vals = []
            for cell in cells_raw:
                if not cell:
                    raise ValueError("มีช่องว่างในเมทริกซ์ที่ยังไม่ได้กรอกค่า")
                sub_tokens = tokenize_latex(cell)
                sub_parser = LatexParser(sub_tokens, self.angle_mode)
                row_vals.append(sub_parser.parse_expression())
            matrix_rows.append(row_vals)
        return Matrix(matrix_rows)

    def _parse_function(self) -> Any:
        fn = self.consume().value

        if fn == "sqrt":
            order = None
            if self.match("DELIM", "["):
                order = self.parse_expression()
                if not self.match("DELIM", "]"):
                    raise ValueError("ขาด ']' ในรากที่ n")
            arg = self.parse_braced_or_single_expr()
            if order is not None:
                return sp_root(arg, order)
            return sqrt(arg)

        if fn == "abs":
            arg = self.parse_braced_or_single_expr()
            return Abs(arg)

        if fn == "det":
            self.used_matrix = True
            arg = self.parse_braced_or_single_expr()
            if not isinstance(arg, Matrix):
                raise ValueError("\\det ใช้ได้กับเมทริกซ์เท่านั้น")
            if arg.rows != arg.cols:
                raise ValueError("เมทริกซ์ที่จะหาค่าดีเทอร์มิแนนต์ต้องเป็นเมทริกซ์จัตุรัส")
            return arg.det()

        # Log with optional base: \log_{b}(x)
        if fn == "log":
            self.used_trig_or_log = True
            base = sp.Integer(10)
            if self.match("OP", "_"):
                base = self.parse_braced_or_single_expr()
            arg = self._parse_func_arg()
            return log(arg, base)

        if fn == "ln":
            self.used_trig_or_log = True
            arg = self._parse_func_arg()
            return log(arg)

        if fn == "exp":
            self.used_trig_or_log = True
            arg = self._parse_func_arg()
            return exp(arg)

        # Check inverse trig written as \sin^{-1}(x) or exponent \sin^{2}(x)
        power_exp = None
        is_inverse = False
        if self.match("OP", "^"):
            if self.match("DELIM", "{"):
                if (
                    self.match_ahead(0, "OP", "-")
                    and self.match_ahead(1, "NUM", "1")
                    and self.match_ahead(2, "DELIM", "}")
                ):
                    self.consume()
                    self.consume()
                    self.consume()
                    is_inverse = True
                else:
                    power_exp = self.parse_expression()
                    if not self.match("DELIM", "}"):
                        raise ValueError("ขาด '}' หลังเลขชี้กำลังของฟังก์ชัน")
            else:
                power_exp = self.parse_unary()

        arg = self._parse_func_arg()

        trig_map = {
            "sin": sin,
            "cos": cos,
            "tan": tan,
            "csc": csc,
            "sec": sec,
            "cot": cot,
            "arcsin": asin,
            "asin": asin,
            "arccos": acos,
            "acos": acos,
            "arctan": atan,
            "atan": atan,
            "arccot": acot,
            "acot": acot,
            "arcsec": asec,
            "asec": asec,
            "arccsc": acsc,
            "acsc": acsc,
            "sinh": sinh,
            "cosh": cosh,
            "tanh": tanh,
            "coth": coth,
            "sech": sech,
            "csch": csch,
            "arsinh": asinh,
            "asinh": asinh,
            "arcosh": acosh,
            "acosh": acosh,
            "artanh": atanh,
            "atanh": atanh,
            "arcoth": acoth,
            "acoth": acoth,
            "arsech": asech,
            "asech": asech,
            "arcsch": acsch,
            "acsch": acsch,
        }
        inv_map = {
            "sin": asin,
            "cos": acos,
            "tan": atan,
            "csc": acsc,
            "sec": asec,
            "cot": acot,
        }

        if fn in trig_map:
            self.used_trig_or_log = True
            if is_inverse and fn in inv_map:
                res = inv_map[fn](arg)
                return res * 180 / pi if self.angle_mode == "DEG" else res
            if fn in ("arcsin", "arccos", "arctan", "arccot", "arcsec", "arccsc", "asin", "acos", "atan", "acot", "asec", "acsc"):
                res = trig_map[fn](arg)
                return res * 180 / pi if self.angle_mode == "DEG" else res
            if fn in ("sin", "cos", "tan", "csc", "sec", "cot"):
                eff_arg = arg * pi / 180 if self.angle_mode == "DEG" else arg
                res = trig_map[fn](eff_arg)
                return res ** power_exp if power_exp is not None else res
            res = trig_map[fn](arg)
            return res ** power_exp if power_exp is not None else res

        raise ValueError(f"ไม่รู้จักฟังก์ชัน {fn}")

    def _parse_func_arg(self) -> Any:
        if self.match("DELIM", "("):
            arg = self.parse_expression()
            if not self.match("DELIM", ")"):
                raise ValueError("ขาด ')' หลังอาร์กิวเมนต์ฟังก์ชัน")
            return arg
        if self.match("DELIM", "{"):
            arg = self.parse_expression()
            if not self.match("DELIM", "}"):
                raise ValueError("ขาด '}' หลังอาร์กิวเมนต์ฟังก์ชัน")
            return arg
        return self.parse_power()

    def _try_check_derivative_frac(self) -> bool:
        """Peek ahead from after '\\frac' to see if it matches {d}{dx} or {d^n}{dx^n}."""
        saved = self.pos
        try:
            if not self.match("DELIM", "{"):
                return False
            if not self.match("IDENT", "d"):
                return False
            if self.match("OP", "^"):
                if self.match("DELIM", "{"):
                    while self.peek() and not (self.peek().kind == "DELIM" and self.peek().value == "}"):
                        self.consume()
                    if not self.match("DELIM", "}"):
                        return False
                elif self.peek() and self.peek().kind == "NUM":
                    self.consume()
                else:
                    return False
            if not self.match("DELIM", "}"):
                return False

            if not self.match("DELIM", "{"):
                return False
            if not self.match("IDENT", "d"):
                return False
            var_tok = self.peek()
            if not var_tok or var_tok.kind != "IDENT":
                return False
            return True
        finally:
            self.pos = saved

    def _parse_derivative_after_frac(self) -> Any:
        # Parse {d} or {d^n}
        self.match("DELIM", "{")
        self.match("IDENT", "d")
        order = 1
        if self.match("OP", "^"):
            if self.match("DELIM", "{"):
                order_expr = self.parse_expression()
                self.match("DELIM", "}")
                order = int(order_expr)
            else:
                order = int(self.consume().value)
        self.match("DELIM", "}")

        # Parse {dx} or {dx^n}
        self.match("DELIM", "{")
        self.match("IDENT", "d")
        var_name = self.consume().value
        if self.match("OP", "^"):
            if self.match("DELIM", "{"):
                self.parse_expression()
                self.match("DELIM", "}")
            else:
                self.consume()
        self.match("DELIM", "}")

        target = self.parse_braced_or_single_expr()
        var = Symbol(var_name, real=True)
        return sp.Derivative(target, (var, order))

    def _parse_integral(self) -> Any:
        lower = None
        upper = None
        for _ in range(2):
            if self.match("OP", "_"):
                lower = self.parse_braced_or_single_expr()
            elif self.match("OP", "^"):
                upper = self.parse_braced_or_single_expr()

        # Collect integrand until trailing 'd <var>'
        integrand_tokens: List[Token] = []
        depth = 0
        var_name = "x"
        while self.pos < len(self.tokens):
            t = self.tokens[self.pos]
            if t.kind == "DELIM" and t.value in ("(", "{", "["):
                depth += 1
            elif t.kind == "DELIM" and t.value in (")", "}", "]"):
                if depth == 0:
                    break
                depth -= 1

            if (
                depth == 0
                and t.kind == "IDENT"
                and t.value == "d"
                and self.pos + 1 < len(self.tokens)
                and self.tokens[self.pos + 1].kind == "IDENT"
            ):
                var_name = self.tokens[self.pos + 1].value
                self.pos += 2
                break

            integrand_tokens.append(t)
            self.pos += 1

        if not integrand_tokens:
            raise ValueError("ไม่พบนิพจน์ภายในเครื่องหมายอินทิกรัล")

        sub_parser = LatexParser(integrand_tokens, self.angle_mode)
        integrand = sub_parser.parse_expression()
        var = Symbol(var_name, real=True)

        if lower is not None and upper is not None:
            return Integral(integrand, (var, lower, upper))
        return Integral(integrand, var)

    def _parse_limit(self) -> Any:
        var = Symbol("x", real=True)
        point = S.Zero
        direction = "+-"
        if self.match("OP", "_"):
            if not self.match("DELIM", "{"):
                raise ValueError("คาดหวัง '{x \\to a}' หลัง \\lim_")
            var_tok = self.consume()
            var = Symbol(var_tok.value, real=True)
            if not self.match("TO"):
                raise ValueError("คาดหวัง '\\to' ในลิมิต")
            # Parse point up to '}'
            pt_tokens: List[Token] = []
            depth = 0
            while self.pos < len(self.tokens):
                t = self.tokens[self.pos]
                if t.kind == "DELIM" and t.value == "{":
                    depth += 1
                elif t.kind == "DELIM" and t.value == "}":
                    if depth == 0:
                        self.pos += 1
                        break
                    depth -= 1
                pt_tokens.append(t)
                self.pos += 1

            # Check trailing + or - superscript in point e.g. 0^+ or 0^-
            if len(pt_tokens) >= 2 and pt_tokens[-2].kind == "OP" and pt_tokens[-2].value == "^":
                sign_tok = pt_tokens[-1]
                if sign_tok.kind == "OP" and sign_tok.value in ("+", "-"):
                    direction = sign_tok.value
                    pt_tokens = pt_tokens[:-2]
            elif (
                len(pt_tokens) >= 4
                and pt_tokens[-4].kind == "OP"
                and pt_tokens[-4].value == "^"
                and pt_tokens[-3].kind == "DELIM"
                and pt_tokens[-3].value == "{"
                and pt_tokens[-1].kind == "DELIM"
                and pt_tokens[-1].value == "}"
                and pt_tokens[-2].kind == "OP"
                and pt_tokens[-2].value in ("+", "-")
            ):
                direction = pt_tokens[-2].value
                pt_tokens = pt_tokens[:-4]

            pt_parser = LatexParser(pt_tokens, self.angle_mode)
            point = pt_parser.parse_expression()

        body = self.parse_expression()
        return Limit(body, var, point, dir=direction)

    def _parse_sum(self) -> Any:
        var = Symbol("n", real=True)
        lower = S.One
        upper = Symbol("N", real=True)
        for _ in range(2):
            if self.match("OP", "_"):
                if self.match("DELIM", "{"):
                    v_tok = self.consume()
                    var = Symbol(v_tok.value, real=True)
                    self.match("REL", "=")
                    low_tokens: List[Token] = []
                    depth = 0
                    while self.pos < len(self.tokens):
                        t = self.tokens[self.pos]
                        if t.kind == "DELIM" and t.value == "{":
                            depth += 1
                        elif t.kind == "DELIM" and t.value == "}":
                            if depth == 0:
                                self.pos += 1
                                break
                            depth -= 1
                        low_tokens.append(t)
                        self.pos += 1
                    lower = LatexParser(low_tokens, self.angle_mode).parse_expression()
            elif self.match("OP", "^"):
                upper = self.parse_braced_or_single_expr()

        body = self.parse_expression()
        return Sum(body, (var, lower, upper))


# ---------------------------------------------------------------------------
# 2. Graph Metadata Builder (Safe JS Expressions + Key Points)
# ---------------------------------------------------------------------------

def sympy_to_js(expr: Any, angle_mode: str = "RAD") -> Optional[str]:
    try:
        x = Symbol("x", real=True)
        free = expr.free_symbols
        if not free.issubset({x}):
            return None
        # Convert SymPy expr to Python/JS math string
        s = sp.python(expr) if False else None  # unused
        raw = str(expr)
        # Replace SymPy functions with Math.* calls
        replacements = [
            (r"\bpi\b", "Math.PI"),
            (r"\bE\b", "Math.E"),
            (r"\bsin\b", "Math.sin"),
            (r"\bcos\b", "Math.cos"),
            (r"\btan\b", "Math.tan"),
            (r"\basin\b", "Math.asin"),
            (r"\bacos\b", "Math.acos"),
            (r"\batan\b", "Math.atan"),
            (r"\bsqrt\b", "Math.sqrt"),
            (r"\bAbs\b", "Math.abs"),
            (r"\blog\b", "Math.log"),
            (r"\bexp\b", "Math.exp"),
        ]
        # Convert ** to Math.pow? Better use JS ** (supported in all modern browsers!)
        # Wait: in JS, -x**2 is SyntaxError without parens -> wrap unary minus cleanly with sp.printing.jscode if available
        from sympy.printing.jscode import jscode
        js_str = jscode(expr)
        # SymPy jscode produces Math.pow(x, 2), Math.sin(x), Math.PI, etc.
        if "I" in js_str or "oo" in js_str or "zoo" in js_str or "nan" in js_str:
            return None
        return js_str
    except Exception:
        return None


def _safe_float(val: Any) -> Optional[float]:
    try:
        c = complex(val.evalf())
        if abs(c.imag) > 1e-9:
            return None
        f = float(c.real)
        if not math.isfinite(f):
            return None
        if abs(f) < 1e-11:
            return 0.0
        return round(f, 6)
    except Exception:
        return None


def build_graph_for_univariate(expr: Any, label: str = "f(x)", extra_expr: Any = None, extra_label: str = "f'(x)") -> Optional[Dict[str, Any]]:
    x = Symbol("x", real=True)
    if not expr.free_symbols.issubset({x}) or not expr.free_symbols:
        return None

    js_main = sympy_to_js(expr)
    if not js_main:
        return None

    curves = [{"id": "main", "label": label, "exprJs": js_main, "color": "#6366f1", "dashed": False}]
    if extra_expr is not None:
        js_extra = sympy_to_js(extra_expr)
        if js_extra:
            curves.append({"id": "extra", "label": extra_label, "exprJs": js_extra, "color": "#10b981", "dashed": True})

    points: List[Dict[str, Any]] = []
    # y-intercept
    try:
        y0 = _safe_float(expr.subs(x, 0))
        if y0 is not None and abs(y0) < 1e4:
            points.append({"x": 0.0, "y": y0, "kind": "y_intercept", "labelTh": f"จุดตัดแกน Y (0, {y0:g})"})
    except Exception:
        pass

    # roots
    try:
        roots = solve(Eq(expr, 0), x)
        for r in roots[:6]:
            rx = _safe_float(r)
            if rx is not None and abs(rx) < 1e4:
                points.append({"x": rx, "y": 0.0, "kind": "root", "labelTh": f"จุดตัดแกน X ({rx:g}, 0)"})
    except Exception:
        pass

    # local extrema
    try:
        d1 = diff(expr, x)
        d2 = diff(d1, x)
        crits = solve(Eq(d1, 0), x)
        for c in crits[:4]:
            cx = _safe_float(c)
            if cx is None or abs(cx) > 1e4:
                continue
            cy = _safe_float(expr.subs(x, c))
            if cy is None or abs(cy) > 1e4:
                continue
            c2 = _safe_float(d2.subs(x, c))
            kind_th = "จุดวิกฤต"
            if c2 is not None:
                if c2 > 0:
                    kind_th = "จุดต่ำสุดสัมพัทธ์"
                elif c2 < 0:
                    kind_th = "จุดสูงสุดสัมพัทธ์"
            points.append({"x": cx, "y": cy, "kind": "extremum", "labelTh": f"{kind_th} ({cx:g}, {cy:g})"})
    except Exception:
        pass

    return {"curves": curves, "points": points}


# ---------------------------------------------------------------------------
# 3. Domain Solvers & Thai Pedagogical Step Generators
# ---------------------------------------------------------------------------

def fmt_decimal(expr: Any) -> Optional[str]:
    try:
        val = expr.evalf(10)
        if val.is_real is False or I in val.atoms():
            c = complex(val)
            if abs(c.imag) < 1e-10:
                val = sp.Float(c.real, 10)
            else:
                return f"{c.real:.6g} {'+' if c.imag >= 0 else '-'} {abs(c.imag):.6g}i"
        f = float(val)
        if not math.isfinite(f):
            return None
        if abs(f) < 1e-12:
            return "0"
        s = f"{f:.8g}"
        return s
    except Exception:
        return None


def make_step(
    sid: str,
    title_th: str,
    summary_th: str,
    detail_rule_th: str,
    expr_latex: str,
    formula_latex: Optional[str] = None,
) -> Dict[str, Any]:
    step: Dict[str, Any] = {
        "id": sid,
        "titleTh": title_th,
        "summaryTh": summary_th,
        "detailRuleTh": detail_rule_th,
        "expressionLatex": expr_latex,
    }
    if formula_latex:
        step["formulaLatex"] = formula_latex
    return step


def solve_arithmetic_or_trig(expr: Any, input_latex: str, used_trig_log: bool, angle_mode: str) -> Dict[str, Any]:
    domain = "trig_log" if used_trig_log else "arithmetic"
    exact = simplify(expr)
    dec = fmt_decimal(exact)

    steps: List[Dict[str, Any]] = []
    steps.append(
        make_step(
            "step-1",
            "วิเคราะห์นิพจน์ตั้งต้น",
            "จัดรูปนิพจน์ตามลำดับการดำเนินการทางคณิตศาสตร์" if not used_trig_log else f"ตรวจสอบฟังก์ชันตรีโกณมิติ/ลอการิทึม (โหมดมุม: {angle_mode})",
            (
                "ทำในวงเล็บก่อน จากนั้นคำนวณเลขยกกำลังและราก แล้วจึงคูณ-หารจากซ้ายไปขวา และบวก-ลบเป็นลำดับสุดท้าย"
                if not used_trig_log
                else f"ในโหมด {angle_mode}: หากเป็น DEG ระบบจะแปลงมุม θ° เป็น θ·π/180 เรเดียนก่อนคำนวณ และใช้สมบัติลอการิทึมพื้นฐาน"
            ),
            input_latex,
            r"\theta_{\text{rad}} = \theta_{\text{deg}} \cdot \frac{\pi}{180}" if (used_trig_log and angle_mode == "DEG") else None,
        )
    )

    if isinstance(expr, Add) and len(expr.args) > 1:
        part_evals = [sp_latex(simplify(a)) for a in expr.args]
        steps.append(
            make_step(
                "step-2",
                "ลดรูปแต่ละพจน์ย่อย",
                "คำนวณค่าของแต่ละพจน์แล้วนำมารวมกัน",
                "ลดรูปเศษส่วนโดยหารด้วย ห.ร.ม. และถอดรากตัวประกอบกำลังสองสมบูรณ์ออกมานอกเครื่องหมายกรณฑ์",
                " + ".join(part_evals).replace("+ -", "- "),
            )
        )

    ans_latex = sp_latex(exact)
    steps.append(
        make_step(
            "step-final",
            "สรุปผลลัพธ์แม่นยำ",
            "รวมพจน์ทั้งหมดและทอนให้เป็นรูปอย่างง่าย",
            "หากคำตอบเป็นเศษส่วน จะทอนให้เป็นเศษส่วนอย่างต่ำ และคงค่าราก/ค่า π ไว้ในรูปแม่นยำ",
            f"{input_latex} = {ans_latex}",
        )
    )

    alts: List[Dict[str, str]] = []
    if dec and dec != ans_latex:
        alts.append({"labelTh": "ทศนิยม", "latex": dec})
    if exact.is_Rational and not exact.is_Integer and abs(exact.p) > exact.q:
        whole = int(exact.p // exact.q) if exact > 0 else -int((-exact.p) // exact.q)
        rem = abs(int(exact.p)) % int(exact.q)
        alts.append({"labelTh": "จำนวนคละ", "latex": f"{whole}\\frac{{{rem}}}{{{exact.q}}}"})

    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": domain,
        "domainLabelTh": DOMAIN_LABELS_TH[domain],
        "finalAnswerLatex": ans_latex,
        "finalAnswerPlain": str(exact),
        "decimalApprox": dec if dec and dec != ans_latex else None,
        "alternativeForms": alts,
        "methods": [
            {
                "id": "standard",
                "nameTh": "วิธีคำนวณและลดรูปมาตรฐาน",
                "descriptionTh": "แสดงลำดับการลดรูปนิพจน์ให้เป็นค่าแม่นยำ",
                "steps": steps,
            }
        ],
    }


def solve_algebra_equation(lhs: Any, rhs: Any, input_latex: str) -> Dict[str, Any]:
    diff_expr = simplify(expand(lhs - rhs))
    free_vars = sorted(list(diff_expr.free_symbols), key=lambda s: s.name)

    if not free_vars:
        is_true = bool(simplify(lhs - rhs) == 0)
        ans_th = "\\text{เป็นจริงเสมอ (เอกลักษณ์)}" if is_true else "\\text{ไม่มีคำตอบ (สมการเป็นเท็จ)}"
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "algebra",
            "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
            "finalAnswerLatex": ans_th,
            "finalAnswerPlain": "Identity" if is_true else "No solution",
            "alternativeForms": [],
            "methods": [
                {
                    "id": "check-identity",
                    "nameTh": "ตรวจสอบสมการคงตัว",
                    "descriptionTh": "ย้ายข้างเพื่อตรวจค่าคงตัวทั้งสองฝั่ง",
                    "steps": [
                        make_step(
                            "id-1",
                            "ย้ายพจน์มารวมกัน",
                            "ลบทั้งสองข้างด้วยฝั่งขวาเพื่อตรวจสอบความเท่ากัน",
                            "เมื่อตัวแปรหักล้างกันหมด สมการเป็นจริงถ้าผลต่างเท่ากับ 0 และเป็นเท็จถ้าไม่เท่ากับ 0",
                            f"{sp_latex(diff_expr)} = 0",
                        )
                    ],
                }
            ],
        }

    x = Symbol("x", real=True) if Symbol("x", real=True) in free_vars else free_vars[0]

    # Single-variable polynomial detection
    if len(free_vars) == 1:
        try:
            poly = Poly(diff_expr, x)
            deg = poly.degree()
        except Exception:
            poly = None
            deg = -1

        if poly is not None and deg == 1:
            a, b = poly.all_coeffs()
            # a*x + b = 0 -> x = -b/a
            sol = simplify(-b / a)
            sol_latex = sp_latex(sol)
            dec = fmt_decimal(sol)
            steps = [
                make_step(
                    "lin-1",
                    "จัดรูปสมการเชิงเส้น",
                    "ย้ายพจน์ทั้งหมดมาจัดให้อยู่ในรูป ax + b = 0",
                    "นำพจน์ที่มีตัวแปรและค่าคงตัวมารวมกันโดยอาศัยสมบัติการบวกและการลบด้วยจำนวนเดียวกันทั้งสองข้าง",
                    f"{sp_latex(a * x + b)} = 0",
                    r"ax + b = 0",
                ),
                make_step(
                    "lin-2",
                    "แยกค่าคงตัวไปอีกฝั่ง",
                    "ย้ายพจน์ค่าคงตัวไปฝั่งขวาของสมการ",
                    "ลบด้วย b ทั้งสองข้างของสมการเพื่อแยกพจน์ที่มีตัวแปรให้อยู่ฝั่งเดียว",
                    f"{sp_latex(a * x)} = {sp_latex(-b)}",
                ),
                make_step(
                    "lin-3",
                    "หารด้วยสัมประสิทธิ์หน้าตัวแปร",
                    f"หารทั้งสองข้างด้วย {sp_latex(a)} จะได้คำตอบ",
                    "อาศัยสมบัติการหารด้วยจำนวนที่ไม่เป็นศูนย์ทั้งสองข้างเพื่อให้เหลือตัวแปรเพียงตัวเดียว",
                    f"{sp_latex(x)} = {sol_latex}",
                    r"x = -\frac{b}{a}",
                ),
            ]
            graph = build_graph_for_univariate(diff_expr, label=f"y = {sp_latex(diff_expr)}")
            lin_alts: List[Dict[str, str]] = []
            if sol.is_Rational and not sol.is_Integer and abs(sol.p) > sol.q:
                whole = int(sol.p // sol.q) if sol > 0 else -int((-sol.p) // sol.q)
                rem = abs(int(sol.p)) % int(sol.q)
                lin_alts.append({"labelTh": "จำนวนคละ", "latex": f"{sp_latex(x)} = {whole}\\frac{{{rem}}}{{{sol.q}}}"})
            if dec and dec != sol_latex:
                lin_alts.append({"labelTh": "ทศนิยม", "latex": f"{sp_latex(x)} = {dec}"})
            return {
                "ok": True,
                "engine": "sympy",
                "inputLatex": input_latex,
                "domain": "algebra",
                "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
                "finalAnswerLatex": f"{sp_latex(x)} = {sol_latex}",
                "finalAnswerPlain": f"{x} = {sol}",
                "decimalApprox": dec if dec and dec != sol_latex else None,
                "alternativeForms": lin_alts,
                "methods": [
                    {
                        "id": "linear-standard",
                        "nameTh": "วิธีแก้สมการเชิงเส้น",
                        "descriptionTh": "ย้ายข้างและหารด้วยสัมประสิทธิ์หน้าตัวแปร",
                        "steps": steps,
                    }
                ],
                "graph": graph,
            }

        if poly is not None and deg == 2:
            a, b, c = poly.all_coeffs()
            disc = simplify(b**2 - 4 * a * c)
            r1 = simplify((-b - sqrt(disc)) / (2 * a))
            r2 = simplify((-b + sqrt(disc)) / (2 * a))
            roots_unique = [r1] if simplify(r1 - r2) == 0 else [r1, r2]
            ans_latex = ",\\; ".join(f"{sp_latex(x)} = {sp_latex(r)}" for r in roots_unique)
            ans_plain = ", ".join(f"{x} = {r}" for r in roots_unique)

            methods: List[Dict[str, Any]] = []

            # Method 1: Factoring (when roots are rational)
            if disc >= 0 and sqrt(disc).is_Rational:
                factored = factor(a * x**2 + b * x + c)
                f_steps = [
                    make_step(
                        "fac-1",
                        "จัดสมการให้อยู่ในรูปมาตรฐาน",
                        "ย้ายทุกพจน์มาฝั่งซ้ายเพื่อให้ฝั่งขวาเป็น 0",
                        "รูปมาตรฐานของสมการกำลังสองคือ ax² + bx + c = 0",
                        f"{sp_latex(a * x**2 + b * x + c)} = 0",
                        r"ax^2 + bx + c = 0",
                    ),
                    make_step(
                        "fac-2",
                        "แยกตัวประกอบพหุนาม",
                        "แยกพหุนามกำลังสองออกเป็นผลคูณของวงเล็บเชิงเส้น",
                        "หาคู่จำนวนที่บวกกันได้ b และคูณกันได้ a·c เพื่อแยกเป็นสองวงเล็บ",
                        f"{sp_latex(factored)} = 0",
                    ),
                    make_step(
                        "fac-3",
                        "จับแต่ละวงเล็บเท่ากับ 0",
                        "อาศัยสมบัติผลคูณเป็นศูนย์เพื่อหาค่าตัวแปร",
                        "ถ้า A · B = 0 แล้ว A = 0 หรือ B = 0",
                        ans_latex,
                        r"A \cdot B = 0 \implies A = 0 \text{ หรือ } B = 0",
                    ),
                ]
                methods.append(
                    {
                        "id": "factoring",
                        "nameTh": "วิธีแยกตัวประกอบ",
                        "descriptionTh": "แยกพหุนามเป็นผลคูณสองวงเล็บแล้วจับเท่ากับศูนย์",
                        "steps": f_steps,
                    }
                )

            # Method 2: Quadratic Formula (always available)
            q_steps = [
                make_step(
                    "qf-1",
                    "ระบุสัมประสิทธิ์ a, b, c",
                    f"จัดรูป ax² + bx + c = 0 ได้ a = {sp_latex(a)}, b = {sp_latex(b)}, c = {sp_latex(c)}",
                    "เทียบพจน์กับรูปมาตรฐาน ax² + bx + c = 0 เพื่ออ่านค่าสัมประสิทธิ์",
                    f"{sp_latex(a * x**2 + b * x + c)} = 0",
                    r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}",
                ),
                make_step(
                    "qf-2",
                    "คำนวณดิสคริมิแนนต์ (Δ)",
                    f"หาค่า Δ = b² - 4ac ได้ Δ = {sp_latex(disc)}",
                    "ค่า Δ > 0 มีคำตอบจริง 2 ค่า, Δ = 0 มีคำตอบจริง 1 ค่า, Δ < 0 มีคำตอบเป็นจำนวนเชิงซ้อน",
                    f"\\Delta = ({sp_latex(b)})^2 - 4({sp_latex(a)})({sp_latex(c)}) = {sp_latex(disc)}",
                    r"\Delta = b^2 - 4ac",
                ),
                make_step(
                    "qf-3",
                    "แทนค่าลงในสูตรสมการกำลังสอง",
                    "แทน a, b และ Δ ลงในสูตรแล้วลดรูปผลลัพธ์",
                    "คำนวณทั้งกรณีเครื่องหมาย + และ - จากสูตรกำลังสอง",
                    f"{sp_latex(x)} = \\frac{{-{sp_latex(b)} \\pm \\sqrt{{{sp_latex(disc)}}}}}{{2({sp_latex(a)})}} \\implies {ans_latex}",
                    r"x = \frac{-b \pm \sqrt{\Delta}}{2a}",
                ),
            ]
            methods.append(
                {
                    "id": "quadratic-formula",
                    "nameTh": "วิธีใช้สูตรสมการกำลังสอง",
                    "descriptionTh": "ใช้สูตร x = (-b ± √(b² - 4ac)) / 2a ซึ่งใช้ได้กับทุกกรณี",
                    "steps": q_steps,
                }
            )

            # Method 3: Completing the Square
            h = simplify(b / (2 * a))
            k = simplify(c / a - h**2)
            cs_steps = [
                make_step(
                    "cs-1",
                    "หารตลอดด้วยสัมประสิทธิ์หน้า x²",
                    f"หารทั้งสมการด้วย {sp_latex(a)} เพื่อให้สัมประสิทธิ์หน้า x² เป็น 1",
                    "ทำให้สัมประสิทธิ์หน้าพจน์กำลังสองเป็น 1 ก่อนสร้างกำลังสองสมบูรณ์",
                    f"{sp_latex(x**2 + (b / a) * x + c / a)} = 0",
                ),
                make_step(
                    "cs-2",
                    "บวกและจัดเป็นกำลังสองสมบูรณ์",
                    "เติม (b/2a)² เพื่อรวบเป็น (x + h)² = ค่าคงตัว",
                    "ใช้เอกลักษณ์ x² + 2hx + h² = (x + h)² แล้วถอดรากที่สองทั้งสองข้าง",
                    f"\\left({sp_latex(x + h)}\\right)^2 = {sp_latex(-k)}",
                    r"(x + h)^2 = x^2 + 2hx + h^2",
                ),
                make_step(
                    "cs-3",
                    "ถอดรากที่สองและหาค่าตัวแปร",
                    "ถอดรากที่สองทั้งสองฝั่ง (ใส่เครื่องหมาย ±) แล้วย้ายข้าง",
                    "นำ ±√(-k) มารวมกับ -h เพื่อได้คำตอบทั้งหมด",
                    ans_latex,
                ),
            ]
            methods.append(
                {
                    "id": "completing-square",
                    "nameTh": "วิธีทำให้เป็นกำลังสองสมบูรณ์",
                    "descriptionTh": "จัดรูปสมการให้เป็น (x + h)² = ค่าคงตัวแล้วถอดราก",
                    "steps": cs_steps,
                }
            )

            dec_list = [fmt_decimal(r) for r in roots_unique]
            dec_str = ", ".join(d for d in dec_list if d) if all(dec_list) else None
            graph = build_graph_for_univariate(diff_expr, label=f"y = {sp_latex(diff_expr)}")

            return {
                "ok": True,
                "engine": "sympy",
                "inputLatex": input_latex,
                "domain": "algebra",
                "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
                "finalAnswerLatex": ans_latex,
                "finalAnswerPlain": ans_plain,
                "decimalApprox": dec_str,
                "alternativeForms": [{"labelTh": "ค่าประมาณทศนิยม", "latex": dec_str}] if dec_str else [],
                "methods": methods,
                "graph": graph,
            }

    # General equation solve
    target_var = x
    sols = solve(Eq(lhs, rhs), target_var)
    if not sols:
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "algebra",
            "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
            "finalAnswerLatex": "\\text{ไม่พบคำตอบในรูปปิด}",
            "finalAnswerPlain": "No closed-form solution",
            "alternativeForms": [],
            "methods": [
                {
                    "id": "general-none",
                    "nameTh": "แก้สมการทั่วไป",
                    "descriptionTh": "วิเคราะห์สมการด้วยวิธีเชิงสัญลักษณ์",
                    "steps": [
                        make_step(
                            "g-1",
                            "จัดรูปสมการ",
                            "ย้ายข้างเพื่อหาค่าตัวแปรแต่ไม่พบคำตอบในระบบจำนวนปกติ",
                            "สมการนี้อาจไม่มีคำตอบหรือต้องใช้การประมาณค่าเชิงตัวเลข",
                            f"{sp_latex(diff_expr)} = 0",
                        )
                    ],
                }
            ],
        }

    ans_latex = ",\\; ".join(f"{sp_latex(target_var)} = {sp_latex(s)}" for s in sols)
    ans_plain = ", ".join(f"{target_var} = {s}" for s in sols)
    factored_lhs = factor(diff_expr)
    steps = [
        make_step(
            "gen-1",
            "ย้ายทุกพจน์มาฝั่งเดียวกัน",
            "จัดสมการให้อยู่ในรูป F(x) = 0",
            "ลบทั้งสองข้างด้วยฝั่งขวาเพื่อให้สามารถแยกตัวประกอบหรือลดรูปได้",
            f"{sp_latex(diff_expr)} = 0",
        ),
        make_step(
            "gen-2",
            "แยกตัวประกอบ / ลดรูปสมการ",
            "แยกตัวประกอบพหุนามหรือประยุกต์ฟังก์ชันผกผัน",
            "หาตัวประกอบร่วมและใช้สมบัติการแก้สมการเชิงสัญลักษณ์",
            f"{sp_latex(factored_lhs)} = 0",
        ),
        make_step(
            "gen-3",
            "สรุปคำตอบของสมการ",
            "รวบรวมค่าตัวแปรทั้งหมดที่ทำให้สมการเป็นจริง",
            "ตรวจสอบทุกคำตอบที่ได้ในโดเมนของสมการ",
            ans_latex,
        ),
    ]
    graph = build_graph_for_univariate(diff_expr, label=f"y = {sp_latex(diff_expr)}") if len(free_vars) == 1 else None
    sys_alts: List[Dict[str, str]] = []
    if set(vars_sorted) == {x_sym, y_sym}:
        sx = sp_latex(sol.get(x_sym, x_sym))
        sy = sp_latex(sol.get(y_sym, y_sym))
        sys_alts.append({"labelTh": "คู่อันดับ", "latex": f"(x, y) = ({sx}, {sy})"})

    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": ans_latex,
        "finalAnswerPlain": ans_plain,
        "alternativeForms": sys_alts,
        "methods": [
            {
                "id": "general-solve",
                "nameTh": "วิธีแก้สมการเชิงสัญลักษณ์",
                "descriptionTh": "จัดรูปและแยกตัวประกอบเพื่อหาคำตอบ",
                "steps": steps,
            }
        ],
        "graph": graph,
    }


def solve_algebra_expression(expr: Any, input_latex: str) -> Dict[str, Any]:
    simp = simplify(expr)
    expd = expand(expr)
    fact = factor(expr)
    alts: List[Dict[str, str]] = []
    if sp_latex(fact) != sp_latex(simp):
        alts.append({"labelTh": "แยกตัวประกอบ", "latex": sp_latex(fact)})
    if sp_latex(expd) != sp_latex(simp):
        alts.append({"labelTh": "กระจายพจน์", "latex": sp_latex(expd)})

    steps = [
        make_step(
            "alg-1",
            "วิเคราะห์นิพจน์พีชคณิต",
            "รวบรวมพจน์ที่คล้ายกันและจัดลำดับดีกรี",
            "พจน์ที่มีตัวแปรและเลขชี้กำลังเดียวกันสามารถนำสัมประสิทธิ์มาบวกลบกันได้",
            input_latex,
        ),
        make_step(
            "alg-2",
            "ลดรูปและแยกตัวประกอบ",
            "จัดรูปให้อยู่ในรูปอย่างง่ายและรูปแยกตัวประกอบ",
            "ใช้เอกลักษณ์พีชคณิตและตัวประกอบร่วมเพื่อทำให้พจน์กะทัดรัดที่สุด",
            f"{sp_latex(simp)}" if sp_latex(fact) == sp_latex(simp) else f"\\text{{รูปอย่างง่าย: }} {sp_latex(simp)},\\quad \\text{{แยกตัวประกอบ: }} {sp_latex(fact)}",
        ),
    ]
    graph = build_graph_for_univariate(simp, label=f"y = {sp_latex(simp)}")
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": sp_latex(fact) if sp_latex(fact) != sp_latex(expr) else sp_latex(simp),
        "finalAnswerPlain": str(fact if sp_latex(fact) != sp_latex(expr) else simp),
        "alternativeForms": alts,
        "methods": [
            {
                "id": "expr-simplify",
                "nameTh": "วิธีลดรูปและแยกตัวประกอบ",
                "descriptionTh": "จัดรูปพหุนามและแสดงรูปเทียบเท่า",
                "steps": steps,
            }
        ],
        "graph": graph,
    }


def solve_system_of_equations(eq_strings: List[str], input_latex: str, angle_mode: str) -> Dict[str, Any]:
    eqs: List[Eq] = []
    all_vars = set()
    for part in eq_strings:
        if "=" not in part:
            raise ValueError("ระบบสมการต้องมีเครื่องหมาย '=' ในทุกสมการ")
        l_str, r_str = part.split("=", 1)
        lhs = LatexParser(tokenize_latex(l_str), angle_mode).parse_expression()
        rhs = LatexParser(tokenize_latex(r_str), angle_mode).parse_expression()
        eq = Eq(lhs, rhs)
        eqs.append(eq)
        all_vars.update(eq.free_symbols)

    vars_sorted = sorted(list(all_vars), key=lambda v: v.name)
    if not vars_sorted:
        raise ValueError("ไม่พบตัวแปรในระบบสมการ")

    sols = solve(eqs, vars_sorted, dict=True)
    if not sols:
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "algebra",
            "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
            "finalAnswerLatex": "\\text{ไม่มีคำตอบ (สมการขนานกัน)}",
            "finalAnswerPlain": "No solution",
            "alternativeForms": [],
            "methods": [
                {
                    "id": "sys-none",
                    "nameTh": "แก้ระบบสมการ",
                    "descriptionTh": "ตรวจสอบความสอดคล้องของระบบสมการ",
                    "steps": [
                        make_step(
                            "sys-0",
                            "ระบบสมการไม่สอดคล้องกัน",
                            "ไม่พบค่าตัวแปรที่ทำให้ทุกสมการเป็นจริงพร้อมกัน",
                            "ในเชิงเรขาคณิต เส้นตรง/ระนาบของสมการเหล่านี้ขนานกันจึงไม่มีจุดตัด",
                            "\\emptyset",
                        )
                    ],
                }
            ],
        }

    sol = sols[0]
    ans_latex = ",\\; ".join(f"{sp_latex(v)} = {sp_latex(sol.get(v, v))}" for v in vars_sorted)
    ans_plain = ", ".join(f"{v} = {sol.get(v, v)}" for v in vars_sorted)

    steps = [
        make_step(
            "sys-1",
            "ตั้งระบบสมการ",
            f"มีทั้งหมด {len(eqs)} สมการ และ {len(vars_sorted)} ตัวแปร ({', '.join(v.name for v in vars_sorted)})",
            "สามารถแก้ได้โดยวิธีกำจัดตัวแปร (บวกลบสมการ) หรือวิธีแทนค่าตัวแปรหนึ่งลงในอีกสมการ",
            " \\quad \\text{และ} \\quad ".join(sp_latex(e) for e in eqs),
        )
    ]

    # Show intermediate substitution if 2 variables
    if len(vars_sorted) == 2 and len(eqs) >= 2:
        v0, v1 = vars_sorted
        try:
            isolated = solve(eqs[0], v0)
            if isolated:
                steps.append(
                    make_step(
                        "sys-2",
                        f"จัดสมการที่ 1 ในรูปของ {v0.name}",
                        f"ย้ายข้างสมการที่ 1 เพื่อเขียน {v0.name} ในพจน์ของ {v1.name}",
                        "หลักการแทนค่า: แยกตัวแปรหนึ่งให้อยู่ฝั่งซ้าย แล้วนำไปแทนในสมการที่ 2 เพื่อลดเหลือ 1 ตัวแปร",
                        f"{sp_latex(v0)} = {sp_latex(isolated[0])}",
                    )
                )
        except Exception:
            pass

    steps.append(
        make_step(
            "sys-final",
            "แก้หาค่าตัวแปรทั้งหมดและแทนค่ากลับ",
            "หาค่าตัวแปรแรกแล้วแทนกลับเพื่อได้คำตอบครบทุกตัวแปร",
            "นำค่าที่ได้ตรวจคำตอบในทุกสมการตั้งต้นเพื่อความถูกต้อง",
            ans_latex,
        )
    )

    # Graph 2-variable linear systems
    graph_data = None
    x_sym = Symbol("x", real=True)
    y_sym = Symbol("y", real=True)
    if set(vars_sorted) == {x_sym, y_sym} and len(eqs) == 2:
        curves = []
        colors = ["#6366f1", "#10b981"]
        for idx, eq in enumerate(eqs):
            try:
                y_expr = solve(eq, y_sym)
                if y_expr:
                    js_str = sympy_to_js(y_expr[0])
                    if js_str:
                        curves.append({
                            "id": f"sys-{idx}",
                            "label": f"สมการ {idx + 1}",
                            "exprJs": js_str,
                            "color": colors[idx % 2],
                            "dashed": False,
                        })
            except Exception:
                pass
        pts = []
        ix = _safe_float(sol.get(x_sym))
        iy = _safe_float(sol.get(y_sym))
        if ix is not None and iy is not None:
            pts.append({"x": ix, "y": iy, "kind": "intersection", "labelTh": f"จุดตัด ({ix:g}, {iy:g})"})
        if curves:
            graph_data = {"curves": curves, "points": pts}

    sys_alts: List[Dict[str, str]] = []
    if set(vars_sorted) == {x_sym, y_sym}:
        sx = sp_latex(sol.get(x_sym, x_sym))
        sy = sp_latex(sol.get(y_sym, y_sym))
        sys_alts.append({"labelTh": "คู่อันดับ", "latex": f"(x, y) = ({sx}, {sy})"})

    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": ans_latex,
        "finalAnswerPlain": ans_plain,
        "alternativeForms": sys_alts,
        "methods": [
            {
                "id": "system-solve",
                "nameTh": "วิธีแทนค่า / กำจัดตัวแปร",
                "descriptionTh": "แก้ระบบสมการเชิงสัญลักษณ์และหาจุดตัด",
                "steps": steps,
            }
        ],
        "graph": graph_data,
    }


def solve_calculus(expr: Any, input_latex: str) -> Dict[str, Any]:
    steps: List[Dict[str, Any]] = []

    if isinstance(expr, sp.Derivative):
        target = expr.args[0]
        var, order = expr.args[1]
        res = simplify(expr.doit())
        steps.append(
            make_step(
                "diff-1",
                "ระบุฟังก์ชันและตัวแปรที่ต้องการหาอนุพันธ์",
                f"หาอนุพันธ์อันดับที่ {order} เทียบกับตัวแปร {var.name}",
                "ใช้นิยามและกฎการหาอนุพันธ์: กฎผลบวก, กฎค่าคงตัว, กฎเลขชี้กำลัง (Power Rule), กฎลูกโซ่/ผลคูณ/ผลหาร",
                f"\\frac{{d{'' if order == 1 else f'^{order}'}}}{{d{var.name}{'' if order == 1 else f'^{order}'}}}\\left({sp_latex(target)}\\right)",
                r"\frac{d}{dx}(x^n) = n x^{n-1}",
            )
        )
        if order == 1 and isinstance(target, Add):
            term_derivs = [f"\\frac{{d}}{{d{var.name}}}\\left({sp_latex(t)}\\right) = {sp_latex(diff(t, var))}" for t in target.args]
            steps.append(
                make_step(
                    "diff-2",
                    "กระจายอนุพันธ์ทีละพจน์ (Sum Rule)",
                    "แยกหาอนุพันธ์ของแต่ละพจน์ในผลบวก/ผลต่าง",
                    "อนุพันธ์ของผลบวกเท่ากับผลบวกของอนุพันธ์: (f + g)' = f' + g' และอนุพันธ์ของค่าคงตัวเท่ากับ 0",
                    ",\\quad ".join(term_derivs),
                    r"\frac{d}{dx}[f(x) + g(x)] = f'(x) + g'(x)",
                )
            )
        steps.append(
            make_step(
                "diff-final",
                "รวมพจน์และสรุปอนุพันธ์",
                "รวมผลลัพธ์ที่ได้และจัดรูปให้เรียบร้อย",
                "ตรวจสอบการลดรูปพจน์ที่คล้ายกันและคงรูปอย่างง่าย",
                sp_latex(res),
            )
        )
        graph = build_graph_for_univariate(target, label="f(x)", extra_expr=res, extra_label="f'(x)")
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "calculus",
            "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
            "finalAnswerLatex": sp_latex(res),
            "finalAnswerPlain": str(res),
            "alternativeForms": [{"labelTh": "แยกตัวประกอบ", "latex": sp_latex(factor(res))}] if sp_latex(factor(res)) != sp_latex(res) else [],
            "methods": [
                {
                    "id": "calculus-diff",
                    "nameTh": "วิธีใช้กฎการหาอนุพันธ์",
                    "descriptionTh": "กระจายอนุพันธ์และประยุกต์กฎพื้นฐานทีละขั้น",
                    "steps": steps,
                }
            ],
            "graph": graph,
        }

    if isinstance(expr, Integral):
        integrand = expr.args[0]
        limits = expr.args[1]
        if len(limits) == 1:
            var = limits[0]
            antideriv = simplify(integrate(integrand, var))
            if isinstance(antideriv, Integral):
                raise ValueError("ไม่สามารถหาปริพันธ์ไม่จำกัดเขตในรูปปิดได้")
            steps.append(
                make_step(
                    "int-1",
                    "หาปฏิยานุพันธ์ (Antiderivative)",
                    f"อินทิเกรตพจน์เทียบกับ {var.name}",
                    "ใช้กฎกำลัง ∫ xⁿ dx = xⁿ⁺¹/(n+1) (เมื่อ n ≠ -1), กฎเชิงเส้น, และสูตรอินทิกรัลมาตรฐาน",
                    f"\\int {sp_latex(integrand)}\\,d{var.name}",
                    r"\int x^n \,dx = \frac{x^{n+1}}{n+1} + C",
                )
            )
            steps.append(
                make_step(
                    "int-2",
                    "เติมค่าคงตัวของการอินทิเกรต (+ C)",
                    "สำหรับอินทิกรัลไม่จำกัดเขตต้องเติม + C เสมอ",
                    "เพราะอนุพันธ์ของค่าคงตัวใดๆ มีค่าเป็น 0 จึงมีกลุ่มฟังก์ชันคำตอบที่ต่างกันเพียงค่าคงตัว C",
                    f"{sp_latex(antideriv)} + C",
                )
            )
            graph = build_graph_for_univariate(integrand, label="f(x)", extra_expr=antideriv, extra_label="F(x)")
            return {
                "ok": True,
                "engine": "sympy",
                "inputLatex": input_latex,
                "domain": "calculus",
                "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
                "finalAnswerLatex": f"{sp_latex(antideriv)} + C",
                "finalAnswerPlain": f"{antideriv} + C",
                "alternativeForms": [],
                "methods": [
                    {
                        "id": "calculus-indef-int",
                        "nameTh": "วิธีหาอินทิกรัลไม่จำกัดเขต",
                        "descriptionTh": "หาปฏิยานุพันธ์ทีละพจน์และบวกค่าคงตัว C",
                        "steps": steps,
                    }
                ],
                "graph": graph,
            }
        else:
            var, a, b = limits
            antideriv = simplify(integrate(integrand, var))
            val = simplify(integrate(integrand, (var, a, b)))
            fb = simplify(antideriv.subs(var, b))
            fa = simplify(antideriv.subs(var, a))
            dec = fmt_decimal(val)
            steps.append(
                make_step(
                    "dint-1",
                    "หาปฏิยานุพันธ์ F(x)",
                    f"หาปฏิยานุพันธ์ของ {sp_latex(integrand)} เทียบกับ {var.name}",
                    "อินทิเกรตแบบไม่จำกัดเขตก่อนเพื่อให้ได้ฟังก์ชัน F(x)",
                    f"F({var.name}) = {sp_latex(antideriv)}",
                    r"\int_a^b f(x)\,dx = F(b) - F(a)",
                )
            )
            steps.append(
                make_step(
                    "dint-2",
                    "ประยุกต์ทฤษฎีบทหลักมูลของแคลคูลัส",
                    f"แทนขอบเขตบน ({sp_latex(b)}) และขอบเขตล่าง ({sp_latex(a)})",
                    "คำนวณค่า F(b) - F(a) ตามทฤษฎีบทหลักมูลของแคลคูลัส",
                    f"F({sp_latex(b)}) - F({sp_latex(a)}) = \\left({sp_latex(fb)}\\right) - \\left({sp_latex(fa)}\\right)",
                )
            )
            steps.append(
                make_step(
                    "dint-3",
                    "สรุปค่าอินทิกรัลจำกัดเขต",
                    "คำนวณผลต่างและจัดรูปอย่างง่าย",
                    "ค่าที่ได้แสดงพื้นที่สุทธิใต้กราฟในช่วงที่กำหนด",
                    sp_latex(val),
                )
            )
            graph = build_graph_for_univariate(integrand, label="f(x)")
            return {
                "ok": True,
                "engine": "sympy",
                "inputLatex": input_latex,
                "domain": "calculus",
                "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
                "finalAnswerLatex": sp_latex(val),
                "finalAnswerPlain": str(val),
                "decimalApprox": dec if dec and dec != sp_latex(val) else None,
                "alternativeForms": [{"labelTh": "ทศนิยม", "latex": dec}] if dec and dec != sp_latex(val) else [],
                "methods": [
                    {
                        "id": "calculus-def-int",
                        "nameTh": "ทฤษฎีบทหลักมูลของแคลคูลัส",
                        "descriptionTh": "หา F(x) แล้วแทนขอบเขตบนลบขอบเขตล่าง",
                        "steps": steps,
                    }
                ],
                "graph": graph,
            }

    if isinstance(expr, Limit):
        body, var, pt, direction = expr.args
        dir_str = str(direction)
        res = sp_limit(body, var, pt, dir=dir_str)
        # Check indeterminate or direct substitution
        direct_note = "ลองแทนค่าตัวแปรเข้าใกล้จุดลิมิตโดยตรง"
        rule_note = "หากแทนค่าแล้วได้รูปแบบไม่กำหนด (0/0 หรือ ∞/∞) ให้แยกตัวประกอบตัดทอน หรือใช้กฎโลปิตาล (L'Hôpital's Rule)"
        try:
            sub_val = body.subs(var, pt)
            if sub_val in (S.NaN, S.ComplexInfinity, oo, -oo) or sub_val.has(S.NaN):
                direct_note = "การแทนค่าโดยตรงทำให้ได้รูปแบบไม่กำหนด (เช่น 0/0 หรือ ∞/∞) จึงต้องจัดรูปหรือใช้กฎโลปิตาล"
        except Exception:
            pass

        steps.append(
            make_step(
                "lim-1",
                "ตรวจสอบลิมิตเบื้องต้น",
                direct_note,
                rule_note,
                f"\\lim_{{{var.name} \\to {sp_latex(pt)}}} {sp_latex(body)}",
                r"\lim_{x \to a} \frac{f(x)}{g(x)} = \lim_{x \to a} \frac{f'(x)}{g'(x)}",
            )
        )
        steps.append(
            make_step(
                "lim-2",
                "คำนวณค่าลิมิต",
                "ลดรูปหรือหาค่าลิมิตซ้าย-ขวาที่จุดเป้าหมาย",
                "ลิมิตจะมีค่าก็ต่อเมื่อลิมิตซ้ายและลิมิตขวาเข้าสู่ค่าเดียวกัน (หรือพิจารณาฝั่งเดียวตามที่ระบุ)",
                sp_latex(res),
            )
        )
        dec = fmt_decimal(res)
        graph = build_graph_for_univariate(body, label="f(x)")
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "calculus",
            "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
            "finalAnswerLatex": sp_latex(res),
            "finalAnswerPlain": str(res),
            "decimalApprox": dec if dec and dec != sp_latex(res) else None,
            "alternativeForms": [{"labelTh": "ทศนิยม", "latex": dec}] if dec and dec != sp_latex(res) else [],
            "methods": [
                {
                    "id": "calculus-limit",
                    "nameTh": "วิธีวิเคราะห์และหาค่าลิมิต",
                    "descriptionTh": "ตรวจสอบการแทนค่าตรงและจัดการรูปแบบไม่กำหนด",
                    "steps": steps,
                }
            ],
            "graph": graph,
        }

    if isinstance(expr, Sum):
        body, (var, a, b) = expr.args
        res = simplify(summation(body, (var, a, b)))
        steps.append(
            make_step(
                "sum-1",
                "ระบุพจน์ทั่วไปและช่วงผลรวม",
                f"หาผลรวมของ {sp_latex(body)} เมื่อ {var.name} ตั้งแต่ {sp_latex(a)} ถึง {sp_latex(b)}",
                "ใช้สูตรอนุกรมมาตรฐาน (เช่น ∑k, ∑k²) หรืออนุกรมเรขาคณิตในการหาผลรวมรูปปิด",
                sp_latex(expr),
            )
        )
        steps.append(
            make_step(
                "sum-2",
                "สรุปผลรวม",
                "ลดรูปผลลัพธ์จากอนุกรม",
                "รวมพจน์ทั้งหมดเป็นค่าคงตัวหรือนิพจน์รูปปิด",
                sp_latex(res),
            )
        )
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "calculus",
            "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
            "finalAnswerLatex": sp_latex(res),
            "finalAnswerPlain": str(res),
            "alternativeForms": [],
            "methods": [
                {
                    "id": "calculus-sum",
                    "nameTh": "วิธีหาผลรวมอนุกรม",
                    "descriptionTh": "ประยุกต์สูตรผลรวมอนุกรม",
                    "steps": steps,
                }
            ],
        }

    # Mixed calculus expression
    evaluated = simplify(expr.doit())
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "calculus",
        "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
        "finalAnswerLatex": sp_latex(evaluated),
        "finalAnswerPlain": str(evaluated),
        "alternativeForms": [],
        "methods": [
            {
                "id": "calculus-eval",
                "nameTh": "คำนวณนิพจน์แคลคูลัส",
                "descriptionTh": "ประเมินผลลัพธ์เชิงสัญลักษณ์",
                "steps": [
                    make_step(
                        "calc-1",
                        "ประเมินนิพจน์แคลคูลัส",
                        "ดำเนินการหาอนุพันธ์/อินทิกรัล/ลิมิตทีละส่วนแล้วรวมผล",
                        "คำนวณตัวดำเนินการแคลคูลัสในแต่ละพจน์แล้วจัดรูปอย่างง่าย",
                        sp_latex(evaluated),
                    )
                ],
            }
        ],
    }


def solve_matrix_expression(tokens: List[Token], input_latex: str, angle_mode: str) -> Dict[str, Any]:
    parser = LatexParser(tokens, angle_mode)
    val = parser.parse_expression()

    if isinstance(val, Matrix):
        res = simplify(val)
        ans_latex = sp_latex(res)
        steps = [
            make_step(
                "mat-1",
                "ตรวจสอบมิติของเมทริกซ์",
                f"เมทริกซ์ผลลัพธ์มีขนาด {res.rows} × {res.cols}",
                "การบวก/ลบต้องมีมิติเท่ากัน การคูณเมทริกซ์ (m×n)·(n×p) นำแถวของตัวตั้งคูณเชิงจุดกับคอลัมน์ของตัวคูณ และอินเวอร์สใช้สูตร A⁻¹ = adj(A) / det(A)",
                input_latex,
            ),
            make_step(
                "mat-2",
                "คำนวณสมาชิกทุกตำแหน่งของเมทริกซ์",
                "คำนวณสมาชิกแต่ละแถวและคอลัมน์แล้วจัดรูปอย่างง่าย",
                "หากเป็นการหาอินเวอร์สของเมทริกซ์ 2×2: [[a,b],[c,d]]⁻¹ = (1/(ad-bc))·[[d,-b],[-c,a]]",
                ans_latex,
                r"A^{-1} = \frac{1}{\det(A)} \operatorname{adj}(A)",
            ),
        ]
        alts = []
        if res.rows == res.cols:
            try:
                alts.append({"labelTh": "ดีเทอร์มิแนนต์ (det)", "latex": sp_latex(res.det())})
                alts.append({"labelTh": "ทรานสโพส (Aᵀ)", "latex": sp_latex(res.T)})
            except Exception:
                pass
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "matrix_vector",
            "domainLabelTh": DOMAIN_LABELS_TH["matrix_vector"],
            "finalAnswerLatex": ans_latex,
            "finalAnswerPlain": str(res.tolist()),
            "alternativeForms": alts,
            "methods": [
                {
                    "id": "matrix-ops",
                    "nameTh": "วิธีคำนวณเมทริกซ์และเวกเตอร์",
                    "descriptionTh": "ดำเนินการตามพีชคณิตเชิงเส้น",
                    "steps": steps,
                }
            ],
        }

    # Scalar result from matrix/vector expression (e.g. det(A) or dot product)
    exact = simplify(val)
    ans_latex = sp_latex(exact)
    dec = fmt_decimal(exact)
    steps = [
        make_step(
            "mat-s1",
            "ตั้งนิพจน์ดีเทอร์มิแนนต์ / ผลคูณเชิงสเกลาร์",
            "คำนวณค่าเชิงสเกลาร์จากเมทริกซ์หรือเวกเตอร์",
            "สำหรับเมทริกซ์ 2×2: det = ad - bc, สำหรับ 3×3: กระจายโคแฟกเตอร์ตามแถวที่ 1, สำหรับผลคูณจุดเวกเตอร์: u·v = ∑ uᵢvᵢ",
            input_latex,
            r"\det\begin{pmatrix} a & b \\ c & d \end{pmatrix} = ad - bc",
        ),
        make_step(
            "mat-s2",
            "สรุปค่าที่คำนวณได้",
            "ลดรูปผลลัพธ์สุดท้าย",
            "รวมผลคูณย่อยทั้งหมดเป็นค่าสเกลาร์สุทธิ",
            ans_latex,
        ),
    ]
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "matrix_vector",
        "domainLabelTh": DOMAIN_LABELS_TH["matrix_vector"],
        "finalAnswerLatex": ans_latex,
        "finalAnswerPlain": str(exact),
        "decimalApprox": dec if dec and dec != ans_latex else None,
        "alternativeForms": [{"labelTh": "ทศนิยม", "latex": dec}] if dec and dec != ans_latex else [],
        "methods": [
            {
                "id": "matrix-scalar",
                "nameTh": "วิธีหาค่าดีเทอร์มิแนนต์ / สเกลาร์",
                "descriptionTh": "คำนวณตามนิยามพีชคณิตเชิงเส้น",
                "steps": steps,
            }
        ],
    }


def solve_inequality(lhs: Any, rhs: Any, op: str, input_latex: str) -> Dict[str, Any]:
    free_vars = sorted(list((lhs - rhs).free_symbols), key=lambda s: s.name)
    if len(free_vars) != 1:
        raise ValueError("ขณะนี้รองรับอสมการ 1 ตัวแปร")
    x = free_vars[0]
    rel_map = {"<": Lt if False else lhs < rhs, ">": lhs > rhs, "<=": lhs <= rhs, ">=": lhs >= rhs, "!=": Ne(lhs, rhs)}
    rel = rel_map[op]
    sol_set = solveset(rel, x, domain=S.Reals)
    ans_latex = sp_latex(sol_set)
    steps = [
        make_step(
            "ineq-1",
            "จัดรูปอสมการ",
            "ย้ายพจน์ทั้งหมดมาเปรียบเทียบกับ 0",
            "เมื่อคูณหรือหารอสมการด้วยจำนวนลบ ต้องกลับทิศทางเครื่องหมายอสมการเสมอ",
            input_latex,
        ),
        make_step(
            "ineq-2",
            "หาค่าวิกฤตและช่วงคำตอบ",
            "หาจุดที่ทำให้อสมการเท่ากับ 0 แล้วตรวจสอบเครื่องหมายในแต่ละช่วง",
            "เขียนคำตอบในรูปเซตช่วง (Interval Notation)",
            f"{sp_latex(x)} \\in {ans_latex}",
        ),
    ]
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": f"{sp_latex(x)} \\in {ans_latex}",
        "finalAnswerPlain": str(sol_set),
        "alternativeForms": [],
        "methods": [
            {
                "id": "inequality-solve",
                "nameTh": "วิธีแก้อสมการ",
                "descriptionTh": "หาช่วงคำตอบบนเส้นจำนวนจริง",
                "steps": steps,
            }
        ],
    }


def _extract_cases_parts(norm: str) -> Optional[List[str]]:
    cases_m = re.match(r"^(?:\\left\s*\\\{\s*)?\\begin\{cases\}(.*)\\end\{cases\}(?:\s*\\right\s*\.)?$", norm)
    if not cases_m:
        return None
    return [p.strip() for p in re.split(r"\\\\", cases_m.group(1)) if p.strip()]


def _split_top_level_system(norm: str) -> Optional[List[str]]:
    parts = _extract_cases_parts(norm)
    if parts is not None:
        return parts if len(parts) >= 2 else None
    if ";" in norm:
        parts = [p.strip() for p in norm.split(";") if p.strip()]
        return parts if len(parts) >= 2 else None
    return None


def _split_relation(tokens: List[Token]) -> Optional[Tuple[List[Token], str, List[Token]]]:
    depth = 0
    for idx, t in enumerate(tokens):
        if t.kind == "DELIM" and t.value in ("(", "{", "["):
            depth += 1
        elif t.kind == "DELIM" and t.value in (")", "}", "]"):
            depth = max(0, depth - 1)
        elif depth == 0 and t.kind == "REL":
            return tokens[:idx], t.value, tokens[idx + 1 :]
    return None


# ---------------------------------------------------------------------------
# 4. Main Entrypoint: solve_latex(latex, angle_mode) -> JSON string
# ---------------------------------------------------------------------------

def solve_latex(raw_latex: str, angle_mode: str = "RAD") -> str:
    norm = normalize_latex(raw_latex)
    cases_parts = _extract_cases_parts(norm) if norm else None
    if cases_parts is not None:
        if len(cases_parts) == 0:
            norm = ""
        elif len(cases_parts) == 1:
            norm = cases_parts[0]
    if not norm:
        return json.dumps(
            {
                "ok": False,
                "engine": "sympy",
                "inputLatex": "",
                "domain": "arithmetic",
                "domainLabelTh": DOMAIN_LABELS_TH["arithmetic"],
                "finalAnswerLatex": "",
                "finalAnswerPlain": "",
                "alternativeForms": [],
                "methods": [],
                "errorTh": "กรุณาป้อนสมการหรือนิพจน์คณิตศาสตร์",
            },
            ensure_ascii=False,
        )

    try:
        # 1. Check systems of equations
        sys_parts = _split_top_level_system(norm)
        if sys_parts:
            res = solve_system_of_equations(sys_parts, norm, angle_mode)
            return json.dumps(res, ensure_ascii=False)

        tokens = tokenize_latex(norm)
        if not tokens:
            raise ValueError("ไม่พบสัญลักษณ์ทางคณิตศาสตร์")

        # 2. Check vector cross product: Matrix x Matrix (3D vectors)
        has_matrix = any(t.kind == "ENV" and t.value.startswith(("pmatrix", "bmatrix", "vmatrix", "matrix")) for t in tokens)
        has_det = any(t.kind == "FUNC" and t.value == "det" for t in tokens)
        if has_matrix or has_det:
            # Handle explicit 3D cross product with \times before generic parser
            if "\\times" in norm:
                parts = norm.split("\\times")
                if len(parts) == 2:
                    m1 = LatexParser(tokenize_latex(parts[0]), angle_mode).parse_expression()
                    m2 = LatexParser(tokenize_latex(parts[1]), angle_mode).parse_expression()
                    if isinstance(m1, Matrix) and isinstance(m2, Matrix) and sorted(m1.shape) == [1, 3] and sorted(m2.shape) == [1, 3]:
                        v1 = m1.reshape(3, 1)
                        v2 = m2.reshape(3, 1)
                        cross = v1.cross(v2)
                        res = {
                            "ok": True,
                            "engine": "sympy",
                            "inputLatex": norm,
                            "domain": "matrix_vector",
                            "domainLabelTh": DOMAIN_LABELS_TH["matrix_vector"],
                            "finalAnswerLatex": sp_latex(cross),
                            "finalAnswerPlain": str(cross.tolist()),
                            "alternativeForms": [],
                            "methods": [
                                {
                                    "id": "vector-cross",
                                    "nameTh": "วิธีหาผลคูณเชิงเวกเตอร์ (Cross Product)",
                                    "descriptionTh": "คำนวณดีเทอร์มิแนนต์กับเวกเตอร์หนึ่งหน่วย i, j, k",
                                    "steps": [
                                        make_step(
                                            "vc-1",
                                            "ตั้งเมทริกซ์ผลคูณไขว้ 3 มิติ",
                                            "นำเวกเตอร์ u และ v มาเรียงในดีเทอร์มิแนนต์กับ i, j, k",
                                            "u × v = (u₂v₃ - u₃v₂)i - (u₁v₃ - u₃v₁)j + (u₁v₂ - u₂v₁)k",
                                            norm,
                                            r"\mathbf{u} \times \mathbf{v} = \begin{vmatrix} \mathbf{i} & \mathbf{j} & \mathbf{k} \\ u_1 & u_2 & u_3 \\ v_1 & v_2 & v_3 \end{vmatrix}",
                                        ),
                                        make_step(
                                            "vc-2",
                                            "คำนวณองค์ประกอบแต่ละแกน",
                                            "หาค่าองค์ประกอบแกน x, y, z ของเวกเตอร์ผลลัพธ์",
                                            "เวกเตอร์ผลลัพธ์จะตั้งฉากกับทั้งเวกเตอร์ u และ v",
                                            sp_latex(cross),
                                        ),
                                    ],
                                }
                            ],
                        }
                        return json.dumps(res, ensure_ascii=False)

            res = solve_matrix_expression(tokens, norm, angle_mode)
            return json.dumps(res, ensure_ascii=False)

        # 3. Check relation (=, <, >, <=, >=, !=)
        rel_split = _split_relation(tokens)
        if rel_split:
            lhs_tokens, rel_op, rhs_tokens = rel_split
            if not lhs_tokens or not rhs_tokens:
                raise ValueError("สมการไม่สมบูรณ์ทั้งฝั่งซ้ายและฝั่งขวา")
            p_lhs = LatexParser(lhs_tokens, angle_mode)
            p_rhs = LatexParser(rhs_tokens, angle_mode)
            lhs = p_lhs.parse_expression()
            rhs = p_rhs.parse_expression()

            # Check y = f(x) graphing shortcut
            y_sym = Symbol("y", real=True)
            x_sym = Symbol("x", real=True)
            if rel_op == "=" and lhs == y_sym and x_sym in rhs.free_symbols and y_sym not in rhs.free_symbols:
                simp_rhs = simplify(rhs)
                graph = build_graph_for_univariate(simp_rhs, label=f"y = {sp_latex(simp_rhs)}")
                res = {
                    "ok": True,
                    "engine": "sympy",
                    "inputLatex": norm,
                    "domain": "graphing",
                    "domainLabelTh": DOMAIN_LABELS_TH["graphing"],
                    "finalAnswerLatex": f"y = {sp_latex(simp_rhs)}",
                    "finalAnswerPlain": f"y = {simp_rhs}",
                    "alternativeForms": [{"labelTh": "แยกตัวประกอบ", "latex": f"y = {sp_latex(factor(simp_rhs))}"}] if sp_latex(factor(simp_rhs)) != sp_latex(simp_rhs) else [],
                    "methods": [
                        {
                            "id": "graph-fn",
                            "nameTh": "วิเคราะห์ฟังก์ชันและกราฟ 2 มิติ",
                            "descriptionTh": "หาจุดตัดแกน X, จุดตัดแกน Y และจุดสูงสุด/ต่ำสุดสัมพัทธ์",
                            "steps": [
                                make_step(
                                    "gr-1",
                                    "จัดรูปฟังก์ชัน y = f(x)",
                                    "เตรียมฟังก์ชันและหาลักษณะสำคัญบนระนาบพิกัดฉาก",
                                    "จุดตัดแกน Y หาจาก x = 0, จุดตัดแกน X หาจาก f(x) = 0 และจุดวิกฤตหาจาก f'(x) = 0",
                                    f"y = {sp_latex(simp_rhs)}",
                                )
                            ],
                        }
                    ],
                    "graph": graph,
                }
                return json.dumps(res, ensure_ascii=False)

            if rel_op == "=":
                res = solve_algebra_equation(lhs, rhs, norm)
            else:
                res = solve_inequality(lhs, rhs, rel_op, norm)
            return json.dumps(res, ensure_ascii=False)

        # 4. General single expression (Calculus / Algebra / Trig & Log / Arithmetic)
        parser = LatexParser(tokens, angle_mode)
        expr = parser.parse_expression()
        if parser.pos < len(tokens):
            raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")

        if parser.used_calculus or expr.has(sp.Derivative, Integral, Limit, Sum):
            res = solve_calculus(expr, norm)
            return json.dumps(res, ensure_ascii=False)

        if expr.free_symbols:
            res = solve_algebra_expression(expr, norm)
            return json.dumps(res, ensure_ascii=False)

        res = solve_arithmetic_or_trig(expr, norm, parser.used_trig_or_log, angle_mode)
        return json.dumps(res, ensure_ascii=False)

    except ZeroDivisionError:
        err_msg = "เกิดการหารด้วยศูนย์ (ไม่สามารถคำนวณได้)"
    except Exception as exc:
        err_msg = str(exc) or "รูปแบบสมการไม่ถูกต้อง กรุณาตรวจสอบวงเล็บหรือเครื่องหมาย"

    return json.dumps(
        {
            "ok": False,
            "engine": "sympy",
            "inputLatex": norm,
            "domain": "arithmetic",
            "domainLabelTh": DOMAIN_LABELS_TH["arithmetic"],
            "finalAnswerLatex": "",
            "finalAnswerPlain": "",
            "alternativeForms": [],
            "methods": [],
            "errorTh": err_msg,
        },
        ensure_ascii=False,
    )
