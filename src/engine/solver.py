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
    Intersection,
    Le,
    Limit,
    Lt,
    Matrix,
    Mul,
    Ne,
    Number,
    Poly,
    Pow,
    Product,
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
    latex as _sp_latex,
    limit as sp_limit,
    linsolve,
    log,
    oo,
    pi,
    product as sp_product,
    real_root,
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


def sp_latex(expr: Any, **kwargs: Any) -> str:
    kwargs.setdefault("ln_notation", True)
    return _sp_latex(expr, **kwargs)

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

def read_latex_arg(s: str, idx: int) -> Optional[Tuple[str, int]]:
    """Read a single LaTeX argument: brace-balanced `{...}`, a `\\cmd`, or a single atom char."""
    n = len(s)
    while idx < n and s[idx] == " ":
        idx += 1
    if idx >= n:
        return None
    if s[idx] == "{":
        try:
            return read_braced(s, idx)
        except ValueError:
            return None
    if s[idx] == "\\":
        j = idx + 1
        while j < n and s[j].isalpha():
            j += 1
        if j == idx + 1:
            return None
        return s[idx:j], j
    if s[idx] in ("}", ")", "]"):
        return None
    return s[idx], idx + 1


def replace_mixed_fractions(s: str) -> str:
    """Convert mixed fractions like `1\\:\\frac{2}{3}`, `2\\:\\frac12`, or `1\\:\\frac{\\sqrt{4}}{3}`."""
    pattern = re.compile(r"(\d+)\s*\\:\s*\\(?:d|t)?frac(?![a-zA-Z])")
    out: List[str] = []
    last_idx = 0
    pos = 0
    while True:
        m = pattern.search(s, pos)
        if not m:
            break
        whole = m.group(1)
        arg_a = read_latex_arg(s, m.end())
        if arg_a is None:
            pos = m.end()
            continue
        arg_b = read_latex_arg(s, arg_a[1])
        if arg_b is None:
            pos = m.end()
            continue
        out.append(s[last_idx : m.start()])
        out.append(f"(({whole})+\\frac{{{arg_a[0]}}}{{{arg_b[0]}}})")
        last_idx = arg_b[1]
        pos = last_idx
    if last_idx == 0:
        return s
    out.append(s[last_idx:])
    return "".join(out)


def normalize_binom_args(s: str) -> str:
    """Normalize unbraced `\\binom42`, `\\binom{10}3`, `\\binom4{10}` into `\\binom{n}{k}`."""
    pattern = re.compile(r"\\binom(?![a-zA-Z])")
    out: List[str] = []
    last_idx = 0
    pos = 0
    while True:
        m = pattern.search(s, pos)
        if not m:
            break
        arg_a = read_latex_arg(s, m.end())
        if arg_a is None:
            pos = m.end()
            continue
        arg_b = read_latex_arg(s, arg_a[1])
        if arg_b is None:
            pos = m.end()
            continue
        out.append(s[last_idx : m.start()])
        out.append(f"\\binom{{{normalize_binom_args(arg_a[0])}}}{{{normalize_binom_args(arg_b[0])}}}")
        last_idx = arg_b[1]
        pos = last_idx
    if last_idx == 0:
        return s
    out.append(s[last_idx:])
    return "".join(out)


def normalize_latex(raw: str) -> str:
    s = raw.strip()
    if not s:
        return ""
    s = re.sub(r"\\placeholder\{[^}]*\}", "", s)
    # Unwrap \left\{\begin{cases}...\end{cases}\right. BEFORE stripping \left/\right
    s = re.sub(
        r"\\left\s*\\\{\s*\\begin\{cases\}([\s\S]*?)\\end\{cases\}\s*\\right\s*\.",
        r"\\begin{cases}\1\\end{cases}",
        s,
    )
    # Convert mixed fractions (both braced/nested and unbraced MathLive output like 2\:\frac12)
    s = replace_mixed_fractions(s)
    # Normalize unbraced \binom42 -> \binom{4}{2}
    s = normalize_binom_args(s)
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
    # Unwrap MathLive 0.111.4 \operatorname{\mathrm{arccot}} -> \operatorname{arccot}
    # Keep \operatorname{...} intact so KaTeX renders all 12 trig/hyperbolic functions cleanly
    s = re.sub(r"\\operatorname\{\s*\\(?:mathrm|text|rm)\{([^}]+)\}\s*\}", r"\\operatorname{\1}", s)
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


GREEK_SYMBOLS = {
    "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta",
    "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi",
    "rho", "varrho", "sigma", "varsigma", "tau", "upsilon", "phi", "varphi",
    "chi", "psi", "omega",
    "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
}

SKIP_CMDS = {
    "quad", "qquad", "enspace", "space", "thinspace", "medspace", "thickspace",
    "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle",
    "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr",
    "limits", "nolimits",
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
            if cmd == "cdot":
                tokens.append(Token("OP", "*"))
            elif cmd == "times":
                tokens.append(Token("OP", "×"))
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
                arg_a = read_latex_arg(s, j)
                if arg_a is not None:
                    arg_b = read_latex_arg(s, arg_a[1])
                    if arg_b is not None:
                        tokens.append(Token("CMD", "frac"))
                        tokens.append(Token("DELIM", "{"))
                        tokens.extend(tokenize_latex(arg_a[0]))
                        tokens.append(Token("DELIM", "}"))
                        tokens.append(Token("DELIM", "{"))
                        tokens.extend(tokenize_latex(arg_b[0]))
                        tokens.append(Token("DELIM", "}"))
                        i = arg_b[1]
                        continue
                tokens.append(Token("CMD", "frac"))
            elif cmd == "operatorname":
                arg_op = read_latex_arg(s, j)
                if arg_op is None:
                    raise ValueError("คำสั่ง \\operatorname ไม่สมบูรณ์")
                op_name = arg_op[0].strip()
                op_name = re.sub(r"^\\(?:mathrm|text|rm)\{([^}]+)\}$", r"\1", op_name).strip()
                if op_name.startswith("\\"):
                    op_name = op_name[1:]
                if op_name in FUNC_CMDS:
                    tokens.append(Token("FUNC", op_name))
                elif op_name in ("int", "lim", "sum", "prod"):
                    tokens.append(Token("CALC", op_name))
                else:
                    raise ValueError(f"ไม่รองรับคำสั่ง \\operatorname{{{op_name}}}")
                i = arg_op[1]
                continue
            elif cmd == "binom":
                tokens.append(Token("CMD", "binom"))
            elif cmd == "vec":
                tokens.append(Token("CMD", "vec"))
            elif cmd in ("int", "lim", "sum", "prod"):
                tokens.append(Token("CALC", cmd))
            elif cmd in ("top",):
                tokens.append(Token("IDENT", "T"))
            elif cmd in FUNC_CMDS:
                tokens.append(Token("FUNC", cmd))
            elif cmd in GREEK_SYMBOLS:
                tokens.append(Token("IDENT", cmd))
            elif cmd in SKIP_CMDS:
                pass
            elif cmd in ("pm", "mp"):
                raise ValueError(f"ยังไม่รองรับเครื่องหมาย \\{cmd} ในนิพจน์เดียว กรุณาแยกคำนวณกรณี + และ -")
            elif cmd == "partial":
                raise ValueError("ยังไม่รองรับอนุพันธ์ย่อย (\\partial) กรุณาใช้อนุพันธ์ปกติ \\frac{d}{dx}")
            else:
                raise ValueError(f"ไม่รองรับคำสั่ง LaTeX '\\{cmd}'")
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
    def __init__(
        self,
        tokens: List[Token],
        angle_mode: str = "RAD",
        bound_vars: Optional[set] = None,
    ):
        self.tokens = tokens
        self.pos = 0
        self.angle_mode = angle_mode
        self.bound_vars = set(bound_vars) if bound_vars else set()
        self.in_abs_depth = 0
        self.used_trig_or_log = False
        self.used_matrix = False
        self.used_calculus = False
        self.used_cross_product = False

    def peek(self, offset: int = 0) -> Optional[Token]:
        idx = self.pos + offset
        return self.tokens[idx] if 0 <= idx < len(self.tokens) else None

    def consume(self) -> Token:
        if self.pos >= len(self.tokens):
            raise ValueError("นิพจน์ไม่สมบูรณ์")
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
        if tok.kind == "DELIM" and tok.value == "|" and self.in_abs_depth == 0:
            return True
        return False

    def parse_mul_div(self) -> Any:
        left = self.parse_unary()
        while True:
            tok = self.peek()
            if tok and tok.kind == "OP" and tok.value in ("*", "/", "×"):
                op = self.consume().value
                right = self.parse_unary()
                if op == "*":
                    left = self._apply_mul(left, right, is_cross=False)
                elif op == "×":
                    left = self._apply_mul(left, right, is_cross=True)
                else:
                    if isinstance(right, Matrix):
                        raise ValueError("ไม่สามารถหารด้วยเมทริกซ์โดยตรงได้")
                    left = left / right
            elif self._starts_implicit_factor():
                # Do not swallow dx in integral if trailing
                if self._looks_like_dx():
                    break
                right = self.parse_unary()
                left = self._apply_mul(left, right, is_cross=False)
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

    def _apply_mul(self, left: Any, right: Any, is_cross: bool = False) -> Any:
        if isinstance(left, Matrix) and isinstance(right, Matrix):
            if is_cross:
                if sorted(left.shape) == [1, 3] and sorted(right.shape) == [1, 3]:
                    self.used_cross_product = True
                    return left.reshape(3, 1).cross(right.reshape(3, 1))
                is_left_vec = left.rows == 1 or left.cols == 1
                is_right_vec = right.rows == 1 or right.cols == 1
                if is_left_vec and is_right_vec and left.cols != right.rows:
                    raise ValueError("ผลคูณเชิงเวกเตอร์ (Cross Product) รองรับเฉพาะเวกเตอร์ 3 มิติ")
            # Vector dot product if both are column/row vectors with matching shape and caller used * / \cdot
            if not is_cross and left.shape == right.shape and (left.cols == 1 or left.rows == 1):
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

    def _consume_primary_postfix(self, base: Any) -> Any:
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
        base = self._consume_primary_postfix(self.parse_primary())
        if self.match("OP", "^"):
            # Handle A^{-1}, A^-1, A^{T}, and A^T for matrices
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
                if exp_tok and exp_tok.kind == "IDENT" and exp_tok.value == "T":
                    self.consume()
                    return base.T
                if (
                    exp_tok
                    and exp_tok.kind == "OP"
                    and exp_tok.value == "-"
                    and self.match_ahead(1, "NUM", "1")
                ):
                    self.consume()
                    self.consume()
                    if base.rows != base.cols:
                        raise ValueError("เมทริกซ์ที่จะหาอินเวอร์สต้องเป็นเมทริกซ์จัตุรัส")
                    if base.det() == 0:
                        raise ValueError("เมทริกซ์นี้เป็นเอกฐาน (det = 0) จึงไม่มีอินเวอร์ส")
                    return base.inv()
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
            if (
                getattr(base, "is_Number", False)
                and base.is_real
                and base < 0
                and getattr(exp_val, "is_Rational", False)
                and not exp_val.is_Integer
                and int(exp_val.q) % 2 == 1
            ):
                return real_root(base, int(exp_val.q)) ** int(exp_val.p)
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
                    if mat.rows != mat.cols:
                        raise ValueError("เมทริกซ์ที่จะหาค่าดีเทอร์มิแนนต์ต้องเป็นเมทริกซ์จัตุรัส")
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
            if calc_cmd == "prod":
                return self._parse_prod()

        if tok.kind == "FUNC":
            return self._parse_function()

        if tok.kind == "IDENT":
            name = self.consume().value
            if name in self.bound_vars:
                return Symbol(name, real=True)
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
                self.in_abs_depth += 1
                try:
                    expr = self.parse_expression()
                    if not self.match("DELIM", "|"):
                        raise ValueError("เครื่องหมายค่าสัมบูรณ์ '|' ไม่ครบคู่")
                    return Abs(expr)
                finally:
                    self.in_abs_depth -= 1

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
                sub_parser = LatexParser(sub_tokens, self.angle_mode, self.bound_vars)
                val = sub_parser.parse_expression()
                if sub_parser.pos < len(sub_tokens):
                    raise ValueError("มีสัญลักษณ์ส่วนเกินภายในสมาชิกเมทริกซ์")
                row_vals.append(val)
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
                if (
                    order.is_Integer
                    and int(order) > 0
                    and int(order) % 2 == 1
                    and arg.is_Number
                    and arg.is_real
                    and arg < 0
                ):
                    return real_root(arg, int(order))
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
        return self.parse_unary()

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
            self.consume()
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
            # Verify closing brace so \frac{d}{dx + 1} is NOT misread as a derivative
            if not self.match("DELIM", "}"):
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

        was_bound = var_name in self.bound_vars
        self.bound_vars.add(var_name)
        try:
            tok = self.peek()
            if tok and tok.kind == "DELIM" and tok.value in ("(", "{"):
                target = self.parse_braced_or_single_expr()
            else:
                # Support unparenthesized derivatives like \frac{d}{dx} x^2 or \frac{d}{dx} 2x
                target = self.parse_mul_div()
        finally:
            if not was_bound:
                self.bound_vars.discard(var_name)
        var = Symbol(var_name, real=True)
        return sp.Derivative(target, (var, order))

    def _extract_dx_from_frac_integrand(self, integrand_tokens: List[Token]) -> Optional[Tuple[List[Token], str]]:
        """Handle integrals like \\int \\frac{dx}{x} or \\int \\frac{2\\,dt}{t+1}."""
        if len(integrand_tokens) < 6:
            return None
        if not (
            integrand_tokens[0].kind == "CMD"
            and integrand_tokens[0].value == "frac"
            and integrand_tokens[1].kind == "DELIM"
            and integrand_tokens[1].value == "{"
        ):
            return None
        depth = 0
        num_end = -1
        for idx in range(1, len(integrand_tokens)):
            t = integrand_tokens[idx]
            if t.kind == "DELIM" and t.value == "{":
                depth += 1
            elif t.kind == "DELIM" and t.value == "}":
                depth -= 1
                if depth == 0:
                    num_end = idx
                    break
        if num_end == -1:
            return None
        num_tokens = integrand_tokens[2:num_end]
        if (
            len(num_tokens) >= 2
            and num_tokens[-2].kind == "IDENT"
            and num_tokens[-2].value == "d"
            and num_tokens[-1].kind == "IDENT"
        ):
            var_name = num_tokens[-1].value
            remaining_num = num_tokens[:-2]
            if not remaining_num:
                remaining_num = [Token("NUM", "1")]
            new_tokens = (
                integrand_tokens[:2]
                + remaining_num
                + integrand_tokens[num_end:]
            )
            return new_tokens, var_name
        return None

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
        found_dx = False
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
                found_dx = True
                break

            integrand_tokens.append(t)
            self.pos += 1

        if not integrand_tokens:
            raise ValueError("ไม่พบนิพจน์ภายในเครื่องหมายอินทิกรัล")

        if not found_dx:
            frac_dx = self._extract_dx_from_frac_integrand(integrand_tokens)
            if frac_dx is not None:
                integrand_tokens, var_name = frac_dx

        sub_parser = LatexParser(
            integrand_tokens,
            self.angle_mode,
            self.bound_vars | {var_name},
        )
        integrand = sub_parser.parse_expression()
        if sub_parser.pos < len(integrand_tokens):
            raise ValueError("มีสัญลักษณ์ส่วนเกินภายในเครื่องหมายอินทิกรัล")
        if sub_parser.used_trig_or_log:
            self.used_trig_or_log = True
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
            if not self.peek() or self.peek().kind != "IDENT":
                raise ValueError("คาดหวังตัวแปรหลัง '\\lim_{'")
            var_tok = self.consume()
            var = Symbol(var_tok.value, real=True)
            if not self.match("TO"):
                raise ValueError("คาดหวัง '\\to' ในลิมิต")
            # Parse point up to '}'
            pt_tokens: List[Token] = []
            depth = 0
            found_close = False
            while self.pos < len(self.tokens):
                t = self.tokens[self.pos]
                if t.kind == "DELIM" and t.value == "{":
                    depth += 1
                elif t.kind == "DELIM" and t.value == "}":
                    if depth == 0:
                        self.pos += 1
                        found_close = True
                        break
                    depth -= 1
                pt_tokens.append(t)
                self.pos += 1
            if not found_close or not pt_tokens:
                raise ValueError("ขอบเขตลิมิตไม่สมบูรณ์")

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

            pt_parser = LatexParser(pt_tokens, self.angle_mode, self.bound_vars)
            point = pt_parser.parse_expression()
            if pt_parser.pos < len(pt_tokens):
                raise ValueError("จุดเป้าหมายของลิมิตมีสัญลักษณ์ส่วนเกิน")

        was_bound = var.name in self.bound_vars
        self.bound_vars.add(var.name)
        try:
            body = self.parse_expression()
        finally:
            if not was_bound:
                self.bound_vars.discard(var.name)
        return Limit(body, var, point, dir=direction)

    def _parse_indexed_bounds(self, default_var: str = "n") -> Tuple[Symbol, Any, Any]:
        var = Symbol(default_var, real=True)
        lower = S.One
        upper = Symbol("N", real=True)
        for _ in range(2):
            if self.match("OP", "_"):
                if self.match("DELIM", "{"):
                    if not self.peek() or self.peek().kind != "IDENT":
                        raise ValueError("คาดหวังตัวแปรดัชนีในขอบเขตล่าง")
                    v_tok = self.consume()
                    var = Symbol(v_tok.value, real=True)
                    self.match("REL", "=")
                    low_tokens: List[Token] = []
                    depth = 0
                    found_close = False
                    while self.pos < len(self.tokens):
                        t = self.tokens[self.pos]
                        if t.kind == "DELIM" and t.value == "{":
                            depth += 1
                        elif t.kind == "DELIM" and t.value == "}":
                            if depth == 0:
                                self.pos += 1
                                found_close = True
                                break
                            depth -= 1
                        low_tokens.append(t)
                        self.pos += 1
                    if not found_close or not low_tokens:
                        raise ValueError("ขอบเขตล่างไม่สมบูรณ์")
                    low_parser = LatexParser(low_tokens, self.angle_mode, self.bound_vars)
                    lower = low_parser.parse_expression()
                    if low_parser.pos < len(low_tokens):
                        raise ValueError("ขอบเขตล่างมีสัญลักษณ์ส่วนเกิน")
            elif self.match("OP", "^"):
                upper = self.parse_braced_or_single_expr()
        return var, lower, upper

    def _parse_sum(self) -> Any:
        var, lower, upper = self._parse_indexed_bounds("n")
        was_bound = var.name in self.bound_vars
        self.bound_vars.add(var.name)
        try:
            body = self.parse_expression()
        finally:
            if not was_bound:
                self.bound_vars.discard(var.name)
        return Sum(body, (var, lower, upper))

    def _parse_prod(self) -> Any:
        var, lower, upper = self._parse_indexed_bounds("n")
        was_bound = var.name in self.bound_vars
        self.bound_vars.add(var.name)
        try:
            body = self.parse_expression()
        finally:
            if not was_bound:
                self.bound_vars.discard(var.name)
        return Product(body, (var, lower, upper))


# ---------------------------------------------------------------------------
# 2. Graph Metadata Builder (Safe JS Expressions + Key Points)
# ---------------------------------------------------------------------------

def sympy_to_js(expr: Any, angle_mode: str = "RAD") -> Optional[str]:
    try:
        x = Symbol("x", real=True)
        free = expr.free_symbols
        if not free.issubset({x}):
            return None
        if expr.has(I, oo, -oo, S.ComplexInfinity, S.NaN):
            return None
        from sympy.printing.jscode import jscode
        js_str = jscode(expr)
        if not js_str or "Not supported" in js_str:
            return None
        # Check standalone imaginary/infinity/NaN tokens without matching "I" inside "Math.PI"
        if re.search(r"\b(?:I|oo|zoo|nan|NaN)\b", js_str):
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


def _is_low_degree_rational(expr: Any, x: Symbol) -> bool:
    """Return True only when expr is a polynomial/rational function of degree <= 4 (fast for symbolic solve)."""
    try:
        if not expr.is_rational_function(x):
            return False
        num, den = sp.fraction(sp.together(expr))
        p_num = Poly(num, x) if num.has(x) else None
        p_den = Poly(den, x) if den.has(x) else None
        deg_num = p_num.degree() if p_num is not None else 0
        deg_den = p_den.degree() if p_den is not None else 0
        return deg_num <= 4 and deg_den <= 4
    except Exception:
        return False


def _sample_roots_and_extrema(expr: Any, x: Symbol) -> Tuple[List[float], List[Tuple[float, float, str]]]:
    """Fast numerical root & extremum finder on [-10, 10] for transcendental / high-degree curves."""
    roots_found: List[float] = []
    extrema_found: List[Tuple[float, float, str]] = []
    try:
        f_num = sp.lambdify(x, expr, "math")
    except Exception:
        return roots_found, extrema_found

    def eval_f(xv: float) -> Optional[float]:
        try:
            v = f_num(xv)
            if isinstance(v, complex):
                if abs(v.imag) > 1e-9:
                    return None
                v = v.real
            v = float(v)
            if not math.isfinite(v) or abs(v) > 1e6:
                return None
            return v
        except Exception:
            return None

    def bisect_root(a: float, b: float, fa: float, fb: float) -> Optional[float]:
        for _ in range(28):
            m = 0.5 * (a + b)
            fm = eval_f(m)
            if fm is None:
                return None
            if abs(fm) < 1e-9:
                return m
            if (fa < 0 < fm) or (fa > 0 > fm):
                b, fb = m, fm
            else:
                a, fa = m, fm
        m = 0.5 * (a + b)
        fm = eval_f(m)
        if fm is None or abs(fm) > 1e-2:
            return None
        return m

    lo, hi, steps_n = -10.0, 10.0, 240
    dx = (hi - lo) / steps_n
    xs = [lo + k * dx for k in range(steps_n + 1)]
    ys = [eval_f(xv) for xv in xs]

    for k in range(steps_n):
        y0, y1 = ys[k], ys[k + 1]
        if y0 is None or y1 is None:
            continue
        if abs(y0) < 1e-9:
            rx = round(xs[k], 6)
            if not any(abs(rx - r) < 1e-3 for r in roots_found):
                roots_found.append(rx)
        elif (y0 < 0 < y1) or (y0 > 0 > y1):
            # Avoid false root across a vertical asymptote jump
            if abs(y1 - y0) < 200.0:
                r = bisect_root(xs[k], xs[k + 1], y0, y1)
                if r is not None:
                    rx = 0.0 if abs(r) < 1e-7 else round(r, 6)
                    if not any(abs(rx - prev) < 1e-3 for prev in roots_found):
                        roots_found.append(rx)
        if len(roots_found) >= 6:
            break

    # Local extrema via discrete slope sign changes + golden-section refinement
    for k in range(1, steps_n):
        ym, y0, yp = ys[k - 1], ys[k], ys[k + 1]
        if ym is None or y0 is None or yp is None:
            continue
        if abs(y0 - ym) > 100.0 or abs(yp - y0) > 100.0:
            continue
        is_min = y0 < ym and y0 < yp
        is_max = y0 > ym and y0 > yp
        if not (is_min or is_max):
            continue
        a, b = xs[k - 1], xs[k + 1]
        phi = (math.sqrt(5.0) - 1.0) / 2.0
        for _ in range(22):
            c1 = b - phi * (b - a)
            c2 = a + phi * (b - a)
            fc1 = eval_f(c1)
            fc2 = eval_f(c2)
            if fc1 is None or fc2 is None:
                break
            if (is_min and fc1 < fc2) or (is_max and fc1 > fc2):
                b = c2
            else:
                a = c1
        cx = 0.5 * (a + b)
        cy = eval_f(cx)
        if cy is None or abs(cy) > 1e4:
            continue
        cx_r = 0.0 if abs(cx) < 1e-6 else round(cx, 6)
        cy_r = 0.0 if abs(cy) < 1e-6 else round(cy, 6)
        if not any(abs(cx_r - e[0]) < 1e-2 for e in extrema_found):
            kind_th = "จุดต่ำสุดสัมพัทธ์" if is_min else "จุดสูงสุดสัมพัทธ์"
            extrema_found.append((cx_r, cy_r, kind_th))
        if len(extrema_found) >= 4:
            break

    return roots_found, extrema_found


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

    if _is_low_degree_rational(expr, x):
        # Fast exact symbolic roots & extrema for polynomials / low-degree rational functions
        try:
            roots = solve(Eq(expr, 0), x)
            for r in roots[:6]:
                rx = _safe_float(r)
                if rx is not None and abs(rx) < 1e4:
                    points.append({"x": rx, "y": 0.0, "kind": "root", "labelTh": f"จุดตัดแกน X ({rx:g}, 0)"})
        except Exception:
            pass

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
    else:
        # Fast non-blocking numerical sampling for transcendental / high-degree functions
        num_roots, num_extrema = _sample_roots_and_extrema(expr, x)
        for rx in num_roots:
            points.append({"x": rx, "y": 0.0, "kind": "root", "labelTh": f"จุดตัดแกน X ({rx:g}, 0)"})
        for cx, cy, kind_th in num_extrema:
            points.append({"x": cx, "y": cy, "kind": "extremum", "labelTh": f"{kind_th} ({cx:g}, {cy:g})"})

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

    if exact.has(S.ComplexInfinity, S.NaN) or expr.has(S.ComplexInfinity, S.NaN):
        is_domain_or_pole = used_trig_log or expr.has(factorial, sp.gamma)
        error_th = (
            "ไม่นิยาม (ค่านี้อยู่นอกโดเมนของฟังก์ชัน)"
            if is_domain_or_pole
            else "ไม่นิยาม (หารด้วยศูนย์ไม่ได้)"
        )
        return {
            "ok": False,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": domain,
            "domainLabelTh": DOMAIN_LABELS_TH[domain],
            "finalAnswerLatex": "",
            "finalAnswerPlain": "",
            "alternativeForms": [],
            "methods": [],
            "errorTh": error_th,
        }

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


def _collect_denominators(expr: Any) -> List[Any]:
    denoms: List[Any] = []
    for node in sp.preorder_traversal(expr):
        if isinstance(node, Pow) and node.exp.is_Number and node.exp.is_real and node.exp < 0:
            denoms.append(node.base)
    return denoms


def _is_extraneous_root(candidate: Any, var: Symbol, orig_denoms: List[Any], lhs: Any, rhs: Any) -> bool:
    for d in orig_denoms:
        if d.has(var):
            try:
                if simplify(d.subs(var, candidate)) == 0:
                    return True
            except Exception:
                pass
    try:
        check_val = (lhs - rhs).subs(var, candidate)
        if check_val.has(S.ComplexInfinity, S.NaN, oo, -oo):
            return True
    except Exception:
        pass
    return False


def _extraneous_no_solution_result(input_latex: str, diff_expr: Any) -> Dict[str, Any]:
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": "\\text{ไม่มีคำตอบ (คำตอบทำให้ตัวส่วนเป็น 0)}",
        "finalAnswerPlain": "No solution",
        "alternativeForms": [],
        "methods": [
            {
                "id": "extraneous-check",
                "nameTh": "ตรวจสอบเงื่อนไขตัวส่วน (คำตอบแปลกปลอม)",
                "descriptionTh": "ตัดคำตอบที่ทำให้ตัวส่วนของสมการตั้งต้นเท่ากับศูนย์",
                "steps": [
                    make_step(
                        "ext-1",
                        "ลดรูปสมการและหาค่าที่เป็นไปได้",
                        "จัดรูปสมการเพื่อหาค่าตัวแปรตั้งต้น",
                        "เมื่อจัดรูปสมการเศษส่วน ต้องตรวจสอบเสมอว่าคำตอบที่ได้ไม่ทำให้ตัวส่วนเป็นศูนย์",
                        f"{sp_latex(diff_expr)} = 0",
                    ),
                    make_step(
                        "ext-2",
                        "ตัดคำตอบแปลกปลอมออก",
                        "ค่าที่ได้ทำให้ตัวส่วนในสมการตั้งต้นเท่ากับ 0 จึงไม่นิยาม",
                        "ค่าที่ทำให้ตัวส่วนเป็น 0 ไม่สามารถเป็นคำตอบของสมการได้ (Extraneous Root)",
                        "\\emptyset",
                    ),
                ],
            }
        ],
    }


def solve_algebra_equation(lhs: Any, rhs: Any, input_latex: str, angle_mode: str = "RAD") -> Dict[str, Any]:
    orig_denoms = _collect_denominators(lhs) + _collect_denominators(rhs)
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
            if orig_denoms and _is_extraneous_root(sol, x, orig_denoms, lhs, rhs):
                return _extraneous_no_solution_result(input_latex, diff_expr)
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
                    "หารทั้งสองข้างด้วยสัมประสิทธิ์หน้าตัวแปรเพื่อให้ได้คำตอบ",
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
            if orig_denoms:
                roots_unique = [r for r in roots_unique if not _is_extraneous_root(r, x, orig_denoms, lhs, rhs)]
                if not roots_unique:
                    return _extraneous_no_solution_result(input_latex, diff_expr)
            ans_latex = ",\\; ".join(f"{sp_latex(x)} = {sp_latex(r)}" for r in roots_unique)
            ans_plain = ", ".join(f"{x} = {r}" for r in roots_unique)

            methods: List[Dict[str, Any]] = []

            # Method 1: Factoring (when discriminant is real non-negative and has rational square root)
            can_factor = False
            try:
                can_factor = bool(disc.is_real is True and disc >= 0 and sqrt(disc).is_Rational)
            except TypeError:
                can_factor = False
            if can_factor:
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
            b_latex = sp_latex(b)
            neg_b_latex = f"-({b_latex})" if (b.is_negative is True or b_latex.startswith("-") or "+" in b_latex or " - " in b_latex) else f"-{b_latex}"
            q_steps = [
                make_step(
                    "qf-1",
                    "ระบุสัมประสิทธิ์ a, b, c",
                    "จัดรูป ax² + bx + c = 0 แล้วอ่านค่าสัมประสิทธิ์ a, b และ c",
                    "เทียบพจน์กับรูปมาตรฐาน ax² + bx + c = 0 เพื่ออ่านค่าสัมประสิทธิ์",
                    f"{sp_latex(a * x**2 + b * x + c)} = 0",
                    r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}",
                ),
                make_step(
                    "qf-2",
                    "คำนวณดิสคริมิแนนต์ (Δ)",
                    "หาค่าดิสคริมิแนนต์ Δ = b² − 4ac เพื่อวิเคราะห์ชนิดของคำตอบ",
                    "ค่า Δ > 0 มีคำตอบจริง 2 ค่า, Δ = 0 มีคำตอบจริง 1 ค่า, Δ < 0 มีคำตอบเป็นจำนวนเชิงซ้อน",
                    f"\\Delta = ({b_latex})^2 - 4({sp_latex(a)})({sp_latex(c)}) = {sp_latex(disc)}",
                    r"\Delta = b^2 - 4ac",
                ),
                make_step(
                    "qf-3",
                    "แทนค่าลงในสูตรสมการกำลังสอง",
                    "แทน a, b และ Δ ลงในสูตรแล้วลดรูปผลลัพธ์",
                    "คำนวณทั้งกรณีเครื่องหมาย + และ - จากสูตรกำลังสอง",
                    f"{sp_latex(x)} = \\frac{{{neg_b_latex} \\pm \\sqrt{{{sp_latex(disc)}}}}}{{2({sp_latex(a)})}} \\implies {ans_latex}",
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
                    "หารทั้งสมการด้วยสัมประสิทธิ์หน้า x² เพื่อให้สัมประสิทธิ์เป็น 1",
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
    sols: List[Any] = []
    trig_period_note = False
    provably_no_real = False

    if len(free_vars) == 1 and _has_trig_func(diff_expr):
        period_upper = sp.Integer(360) if angle_mode == "DEG" else 2 * pi
        period_interval = sp.Interval.Ropen(0, period_upper)
        try:
            trig_set = solveset(Eq(lhs, rhs), target_var, domain=S.Reals)
            if trig_set is S.EmptySet:
                provably_no_real = True
            else:
                bounded = Intersection(trig_set, period_interval)
                if isinstance(bounded, sp.FiniteSet) and len(bounded) > 0:
                    sols = sorted(
                        list(bounded),
                        key=lambda v: float(v.evalf()) if _safe_float(v) is not None else 0.0,
                    )
                    trig_period_note = True
                elif isinstance(trig_set, sp.FiniteSet) and len(trig_set) > 0:
                    sols = sorted(
                        list(trig_set),
                        key=lambda v: float(v.evalf()) if _safe_float(v) is not None else 0.0,
                    )
        except Exception:
            pass

    if not sols and not provably_no_real:
        sols = solve(Eq(lhs, rhs), target_var)

    if orig_denoms and sols:
        sols = [s for s in sols if not _is_extraneous_root(s, target_var, orig_denoms, lhs, rhs)]
        if not sols:
            return _extraneous_no_solution_result(input_latex, diff_expr)

    # Check complex roots for degree >= 3 polynomials
    complex_alt: Optional[Dict[str, str]] = None
    if len(free_vars) == 1 and poly is not None and deg >= 3:
        try:
            x_c = Symbol(target_var.name)
            all_sols = solve(Eq(diff_expr.subs(target_var, x_c), 0), x_c)
            if orig_denoms and all_sols:
                all_sols = [
                    s for s in all_sols
                    if not _is_extraneous_root(s, x_c, [d.subs(target_var, x_c) for d in orig_denoms], lhs.subs(target_var, x_c), rhs.subs(target_var, x_c))
                ]
            if len(all_sols) > len(sols):
                complex_alt = {
                    "labelTh": "รวมรากเชิงซ้อน",
                    "latex": ",\\; ".join(f"{sp_latex(target_var)} = {sp_latex(s)}" for s in all_sols),
                }
        except Exception:
            pass

    if not sols:
        is_no_real = provably_no_real
        if not is_no_real and len(free_vars) == 1:
            try:
                if solveset(Eq(lhs, rhs), target_var, domain=S.Reals) is S.EmptySet:
                    is_no_real = True
            except Exception:
                pass
        if is_no_real:
            return {
                "ok": True,
                "engine": "sympy",
                "inputLatex": input_latex,
                "domain": "algebra",
                "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
                "finalAnswerLatex": r"\text{ไม่มีคำตอบในจำนวนจริง}",
                "finalAnswerPlain": "No real solution",
                "alternativeForms": [complex_alt] if complex_alt else [],
                "methods": [
                    {
                        "id": "no-real-solution",
                        "nameTh": "ตรวจสอบโดเมนและเรนจ์ของสมการ",
                        "descriptionTh": "วิเคราะห์ความเป็นไปได้ของคำตอบในระบบจำนวนจริง",
                        "steps": [
                            make_step(
                                "nr-1",
                                "ตรวจสอบเงื่อนไขในระบบจำนวนจริง",
                                "ไม่พบค่าตัวแปรที่เป็นจำนวนจริงซึ่งทำให้สมการเป็นจริง",
                                "เช่น ค่าของรากที่สอง ค่าสัมบูรณ์ เลขยกกำลังฐานบวก หรือช่วงค่าของฟังก์ชันตรีโกณมิติไม่สามารถเท่ากับค่าที่อยู่นอกเรนจ์ได้",
                                f"{sp_latex(diff_expr)} = 0 \\implies \\emptyset",
                            )
                        ],
                    }
                ],
            }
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
    period_label = "[0°, 360°)" if angle_mode == "DEG" else "[0, 2π)"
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
            f"หาคำตอบทั้งหมดในช่วง {period_label}" if trig_period_note else "แยกตัวประกอบพหุนามหรือประยุกต์ฟังก์ชันผกผัน",
            f"สมการตรีโกณมิติมีคำตอบเป็นคาบ จึงแสดงคำตอบทั้งหมดในช่วงหลัก {period_label}" if trig_period_note else "หาตัวประกอบร่วมและใช้สมบัติการแก้สมการเชิงสัญลักษณ์",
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
    gen_alts: List[Dict[str, str]] = []
    if complex_alt:
        gen_alts.append(complex_alt)
    dec_str: Optional[str] = None
    if len(free_vars) == 1:
        dec_list = [fmt_decimal(s) for s in sols]
        if all(dec_list):
            dec_joined = ", ".join(d for d in dec_list if d)
            if dec_joined and dec_joined != ", ".join(sp_latex(s) for s in sols):
                dec_str = dec_joined
                gen_alts.append({"labelTh": "ค่าประมาณทศนิยม", "latex": dec_joined})

    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": ans_latex,
        "finalAnswerPlain": ans_plain,
        "decimalApprox": dec_str,
        "alternativeForms": gen_alts,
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

    final_expr = fact if sp_latex(fact) != sp_latex(expr) else simp
    final_latex = sp_latex(final_expr)

    seen_latex = {final_latex}
    alts: List[Dict[str, str]] = []
    for label_th, candidate in [
        ("แยกตัวประกอบ", fact),
        ("รูปอย่างง่าย", simp),
        ("กระจายพจน์", expd),
    ]:
        cand_latex = sp_latex(candidate)
        if cand_latex not in seen_latex:
            seen_latex.add(cand_latex)
            alts.append({"labelTh": label_th, "latex": cand_latex})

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
        "finalAnswerLatex": final_latex,
        "finalAnswerPlain": str(final_expr),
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
        part_tokens = tokenize_latex(part)
        segs, ops = _split_relations(part_tokens)
        if len(ops) != 1 or ops[0] != "=":
            raise ValueError("ระบบสมการต้องมีเครื่องหมาย '=' เพียงหนึ่งตัวในแต่ละสมการ")
        if not segs[0] or not segs[1]:
            raise ValueError("สมการในระบบสมการไม่สมบูรณ์")
        p_l = LatexParser(segs[0], angle_mode)
        p_r = LatexParser(segs[1], angle_mode)
        lhs = p_l.parse_expression()
        rhs = p_r.parse_expression()
        if p_l.pos < len(segs[0]) or p_r.pos < len(segs[1]):
            raise ValueError("มีสัญลักษณ์ส่วนเกินในระบบสมการ")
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

    if len(sols) == 1:
        sol = sols[0]
        ans_latex = ",\\; ".join(f"{sp_latex(v)} = {sp_latex(sol.get(v, v))}" for v in vars_sorted)
        ans_plain = ", ".join(f"{v} = {sol.get(v, v)}" for v in vars_sorted)
    else:
        ans_latex = "\\; \\text{หรือ} \\; ".join(
            "\\left(" + ",\\; ".join(f"{sp_latex(v)} = {sp_latex(s.get(v, v))}" for v in vars_sorted) + "\\right)"
            for s in sols
        )
        ans_plain = "; ".join(
            "(" + ", ".join(f"{v} = {s.get(v, v)}" for v in vars_sorted) + ")"
            for s in sols
        )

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
            f"หาค่าตัวแปรทั้งหมดที่สอดคล้องกับระบบสมการ (พบ {len(sols)} ชุดคำตอบ)" if len(sols) > 1 else "หาค่าตัวแปรแรกแล้วแทนกลับเพื่อได้คำตอบครบทุกตัวแปร",
            "นำค่าที่ได้ตรวจคำตอบในทุกสมการตั้งต้นเพื่อความถูกต้อง",
            ans_latex,
        )
    )

    # Graph 2-variable systems
    graph_data = None
    x_sym = Symbol("x", real=True)
    y_sym = Symbol("y", real=True)
    if set(vars_sorted) == {x_sym, y_sym} and len(eqs) == 2:
        curves = []
        colors = ["#6366f1", "#10b981"]
        for idx, eq in enumerate(eqs):
            try:
                y_exprs = solve(eq, y_sym)
                for b_idx, y_e in enumerate(y_exprs[:2]):
                    js_str = sympy_to_js(y_e)
                    if js_str:
                        curves.append({
                            "id": f"sys-{idx}-{b_idx}",
                            "label": f"สมการ {idx + 1}" if b_idx == 0 else f"สมการ {idx + 1} (สาขา {b_idx + 1})",
                            "exprJs": js_str,
                            "color": colors[idx % 2],
                            "dashed": False,
                        })
            except Exception:
                pass
        pts = []
        for s in sols:
            ix = _safe_float(s.get(x_sym))
            iy = _safe_float(s.get(y_sym))
            if ix is not None and iy is not None:
                pts.append({"x": ix, "y": iy, "kind": "intersection", "labelTh": f"จุดตัด ({ix:g}, {iy:g})"})
        if curves:
            graph_data = {"curves": curves, "points": pts}

    sys_alts: List[Dict[str, str]] = []
    if set(vars_sorted) == {x_sym, y_sym}:
        pairs = [
            f"({sp_latex(s.get(x_sym, x_sym))}, {sp_latex(s.get(y_sym, y_sym))})"
            for s in sols
        ]
        sys_alts.append({"labelTh": "คู่อันดับ", "latex": f"(x, y) = {',\\; '.join(pairs)}"})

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


def _has_trig_func(expr: Any) -> bool:
    return expr.has(sin, cos, tan, csc, sec, cot, asin, acos, atan, acsc, asec, acot)


def _deg_calculus_note(expr: Any, angle_mode: str) -> str:
    if angle_mode == "DEG" and _has_trig_func(expr):
        return " (หมายเหตุ: โหมดมุม DEG จะแปลง x° เป็น πx/180 เรเดียน หากต้องการผลลัพธ์แคลคูลัสมาตรฐานในหน่วยเรเดียน ให้สลับเป็นโหมด RAD)"
    return ""


def _eval_antideriv_bound(antideriv: Any, var: Symbol, bound: Any, direction: str) -> Optional[Any]:
    try:
        if bound in (oo, -oo):
            val = simplify(sp_limit(antideriv, var, bound))
        else:
            direct = antideriv.subs(var, bound)
            if direct.has(S.NaN, S.ComplexInfinity, oo, -oo):
                val = simplify(sp_limit(antideriv, var, bound, dir=direction))
            else:
                val = simplify(direct)
        if val.has(S.NaN):
            return None
        return val
    except Exception:
        return None


def solve_calculus(expr: Any, input_latex: str, angle_mode: str = "RAD") -> Dict[str, Any]:
    steps: List[Dict[str, Any]] = []
    deg_note = _deg_calculus_note(expr, angle_mode)

    if isinstance(expr, sp.Derivative):
        target = expr.args[0]
        var, order = expr.args[1]
        res = simplify(expr.doit())
        steps.append(
            make_step(
                "diff-1",
                "ระบุฟังก์ชันและตัวแปรที่ต้องการหาอนุพันธ์",
                f"หาอนุพันธ์อันดับที่ {order} เทียบกับตัวแปร {var.name}{deg_note}",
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
                    f"อินทิเกรตฟังก์ชันเทียบกับตัวแปร {var.name}{deg_note}",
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
            val = simplify(integrate(integrand, (var, a, b)))
            if isinstance(val, Integral):
                raise ValueError("ไม่สามารถหาค่าปริพันธ์จำกัดเขตในรูปปิดได้")
            antideriv = simplify(integrate(integrand, var))
            dec = fmt_decimal(val)
            is_divergent = val in (oo, -oo, S.ComplexInfinity) or val.has(oo, -oo, S.ComplexInfinity)

            if not isinstance(antideriv, Integral):
                steps.append(
                    make_step(
                        "dint-1",
                        "หาปฏิยานุพันธ์ F(x)",
                        f"หาปฏิยานุพันธ์ของฟังก์ชันผู้ถูกอินทิเกรตเทียบกับตัวแปร {var.name}{deg_note}",
                        "อินทิเกรตแบบไม่จำกัดเขตก่อนเพื่อให้ได้ฟังก์ชัน F(x)",
                        f"F({var.name}) = {sp_latex(antideriv)}",
                        r"\int_a^b f(x)\,dx = F(b) - F(a)",
                    )
                )

            if is_divergent:
                steps.append(
                    make_step(
                        "dint-2",
                        "ตรวจสอบความลู่เข้าและจุดไม่ต่อเนื่อง",
                        "พบจุดไม่ต่อเนื่อง (ภาวะเอกฐาน) หรือขอบเขตไม่จำกัดภายในช่วงอินทิเกรต ทำให้อินทิกรัลลู่ออก",
                        "อินทิกรัลไม่ตรงแบบ (Improper Integral) ต้องพิจารณาด้วยลิมิตที่จุดไม่ต่อเนื่องหรือขอบเขตอนันต์",
                        f"\\int_{{{sp_latex(a)}}}^{{{sp_latex(b)}}} {sp_latex(integrand)}\\,d{var.name} = {sp_latex(val)}",
                    )
                )
            elif not isinstance(antideriv, Integral):
                fb = _eval_antideriv_bound(antideriv, var, b, "-")
                fa = _eval_antideriv_bound(antideriv, var, a, "+")
                if fb is not None and fa is not None and simplify(fb - fa - val) == 0:
                    steps.append(
                        make_step(
                            "dint-2",
                            "ประยุกต์ทฤษฎีบทหลักมูลของแคลคูลัส",
                            "แทนค่าขอบเขตบนและขอบเขตล่างลงในปฏิยานุพันธ์ (ใช้ลิมิตเมื่อขอบเขตเป็นอนันต์หรือจุดขอบ)",
                            "คำนวณค่า F(b) - F(a) ตามทฤษฎีบทหลักมูลของแคลคูลัส",
                            f"F({sp_latex(b)}) - F({sp_latex(a)}) = \\left({sp_latex(fb)}\\right) - \\left({sp_latex(fa)}\\right)",
                        )
                    )

            steps.append(
                make_step(
                    "dint-3",
                    "สรุปค่าอินทิกรัลจำกัดเขต",
                    "คำนวณผลลัพธ์และจัดรูปอย่างง่าย",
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

        # Check two-sided limit existence when no explicit + / - direction is specified
        if dir_str == "+-" and pt not in (oo, -oo):
            left_lim = None
            right_lim = None
            try:
                left_lim = sp_limit(body, var, pt, dir="-")
            except Exception:
                pass
            try:
                right_lim = sp_limit(body, var, pt, dir="+")
            except Exception:
                pass

            sides_disagree = False
            if left_lim is not None and right_lim is not None:
                if left_lim != right_lim:
                    try:
                        if left_lim.has(oo, -oo, S.ComplexInfinity, S.NaN) or right_lim.has(oo, -oo, S.ComplexInfinity, S.NaN):
                            sides_disagree = True
                        elif simplify(left_lim - right_lim) != 0:
                            sides_disagree = True
                    except Exception:
                        sides_disagree = True

            res = None
            try:
                res = sp_limit(body, var, pt, dir=dir_str)
            except Exception:
                if sides_disagree:
                    res = S.ComplexInfinity
                else:
                    raise

            is_dne = (
                sides_disagree
                or res is S.ComplexInfinity
                or (res is not None and res.has(S.ComplexInfinity, S.NaN))
                or isinstance(res, sp.AccumBounds)
            )
            if is_dne:
                steps.append(
                    make_step(
                        "lim-1",
                        "ตรวจสอบลิมิตซ้ายและลิมิตขวา",
                        f"พิจารณาลิมิตจากฝั่งซ้ายและฝั่งขวาเข้าสู่ {sp_latex(pt)}{deg_note}",
                        "ลิมิตสองข้างจะมีค่าก็ต่อเมื่อลิมิตซ้ายและลิมิตขวาเข้าสู่ค่าเดียวกัน",
                        f"\\lim_{{{var.name} \\to {sp_latex(pt)}}} {sp_latex(body)}",
                    )
                )
                if left_lim is not None and right_lim is not None and sides_disagree:
                    detail_expr = (
                        f"\\lim_{{{var.name} \\to {sp_latex(pt)}^-}} {sp_latex(body)} = {sp_latex(left_lim)}"
                        f" \\neq {sp_latex(right_lim)} = "
                        f"\\lim_{{{var.name} \\to {sp_latex(pt)}^+}} {sp_latex(body)}"
                    )
                    summary_dne = "ลิมิตซ้ายและลิมิตขวาไม่เท่ากัน จึงไม่มีลิมิตสองข้างที่จุดนี้"
                else:
                    detail_expr = r"\text{ไม่มีลิมิต (DNE)}"
                    summary_dne = "ฟังก์ชันไม่ลู่เข้าสู่ค่าเดียวที่จุดเป้าหมาย จึงไม่มีลิมิต"
                steps.append(
                    make_step(
                        "lim-2",
                        "สรุปว่าไม่มีลิมิต (DNE)",
                        summary_dne,
                        "เมื่อลิมิตฝั่งซ้ายไม่เท่ากับลิมิตฝั่งขวา (หรือค่าแกว่งไม่ลู่เข้า) ลิมิตสองข้างจะไม่มีค่า (Does Not Exist)",
                        detail_expr,
                    )
                )
                graph = build_graph_for_univariate(body, label="f(x)")
                return {
                    "ok": True,
                    "engine": "sympy",
                    "inputLatex": input_latex,
                    "domain": "calculus",
                    "domainLabelTh": DOMAIN_LABELS_TH["calculus"],
                    "finalAnswerLatex": r"\text{ไม่มีลิมิต (DNE)}",
                    "finalAnswerPlain": "DNE",
                    "decimalApprox": None,
                    "alternativeForms": [],
                    "methods": [
                        {
                            "id": "calculus-limit",
                            "nameTh": "วิธีวิเคราะห์และหาค่าลิมิต",
                            "descriptionTh": "เปรียบเทียบลิมิตซ้ายและลิมิตขวาที่จุดเป้าหมาย",
                            "steps": steps,
                        }
                    ],
                    "graph": graph,
                }
        else:
            res = sp_limit(body, var, pt, dir=dir_str)

        # Check indeterminate or direct substitution
        direct_note = f"ลองแทนค่าตัวแปรเข้าใกล้จุดลิมิตโดยตรง{deg_note}"
        rule_note = "หากแทนค่าแล้วได้รูปแบบไม่กำหนด (0/0 หรือ ∞/∞) ให้แยกตัวประกอบตัดทอน หรือใช้กฎโลปิตาล (L'Hôpital's Rule)"
        try:
            sub_val = body.subs(var, pt)
            if sub_val in (S.NaN, S.ComplexInfinity, oo, -oo) or sub_val.has(S.NaN):
                direct_note = f"การแทนค่าโดยตรงทำให้ได้รูปแบบไม่กำหนด (เช่น 0/0 หรือ ∞/∞) จึงต้องจัดรูปหรือใช้กฎโลปิตาล{deg_note}"
        except Exception:
            pass

        dir_sup = f"^{{{dir_str}}}" if dir_str in ("+", "-") else ""
        steps.append(
            make_step(
                "lim-1",
                "ตรวจสอบลิมิตเบื้องต้น",
                direct_note,
                rule_note,
                f"\\lim_{{{var.name} \\to {sp_latex(pt)}{dir_sup}}} {sp_latex(body)}",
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
                f"หาผลรวมของอนุกรมเมื่อตัวแปรดัชนี {var.name} เปลี่ยนจากขอบเขตล่างถึงขอบเขตบน",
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
        dec = fmt_decimal(res)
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
                    "id": "calculus-sum",
                    "nameTh": "วิธีหาผลรวมอนุกรม",
                    "descriptionTh": "ประยุกต์สูตรผลรวมอนุกรม",
                    "steps": steps,
                }
            ],
        }

    if isinstance(expr, Product):
        body, (var, a, b) = expr.args
        res = simplify(sp_product(body, (var, a, b)))
        steps.append(
            make_step(
                "prod-1",
                "ระบุพจน์ทั่วไปและช่วงผลคูณ",
                f"หาผลคูณต่อเนื่องเมื่อตัวแปรดัชนี {var.name} เปลี่ยนจากขอบเขตล่างถึงขอบเขตบน",
                "นำพจน์ที่ได้จากการแทนค่าดัชนีทุกค่าในช่วงที่กำหนดมาคูณกัน",
                sp_latex(expr),
            )
        )
        steps.append(
            make_step(
                "prod-2",
                "สรุปผลคูณ",
                "ลดรูปผลลัพธ์ของผลคูณต่อเนื่อง",
                "คำนวณผลคูณทั้งหมดและจัดรูปอย่างง่าย",
                sp_latex(res),
            )
        )
        dec = fmt_decimal(res)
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
                    "id": "calculus-prod",
                    "nameTh": "วิธีหาผลคูณต่อเนื่อง",
                    "descriptionTh": "ประเมินผลคูณของพจน์ตามช่วงดัชนี",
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
                        f"ดำเนินการหาอนุพันธ์/อินทิกรัล/ลิมิตทีละส่วนแล้วรวมผล{deg_note}",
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
    if parser.pos < len(tokens):
        raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")

    if isinstance(val, Matrix):
        res = simplify(val)
        ans_latex = sp_latex(res)
        if parser.used_cross_product:
            steps = [
                make_step(
                    "vc-1",
                    "ตั้งนิพจน์ผลคูณเชิงเวกเตอร์ 3 มิติ",
                    "คำนวณผลคูณไขว้ (Cross Product) ก่อนการบวกลบตามลำดับการดำเนินการ",
                    "u × v = (u₂v₃ - u₃v₂)i - (u₁v₃ - u₃v₁)j + (u₁v₂ - u₂v₁)k",
                    input_latex,
                    r"\mathbf{u} \times \mathbf{v} = \begin{vmatrix} \mathbf{i} & \mathbf{j} & \mathbf{k} \\ u_1 & u_2 & u_3 \\ v_1 & v_2 & v_3 \end{vmatrix}",
                ),
                make_step(
                    "vc-2",
                    "คำนวณองค์ประกอบแต่ละแกน",
                    "หาค่าองค์ประกอบแกน x, y, z ของเวกเตอร์ผลลัพธ์",
                    "เวกเตอร์ผลคูณไขว้จะตั้งฉากกับทั้งเวกเตอร์ u และ v",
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
                "finalAnswerPlain": str(res.tolist()),
                "alternativeForms": [],
                "methods": [
                    {
                        "id": "vector-cross",
                        "nameTh": "วิธีหาผลคูณเชิงเวกเตอร์ (Cross Product)",
                        "descriptionTh": "คำนวณดีเทอร์มิแนนต์กับเวกเตอร์หนึ่งหน่วย i, j, k",
                        "steps": steps,
                    }
                ],
            }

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


def _make_relation_expr(lhs: Any, op: str, rhs: Any) -> Any:
    if op == "<":
        return Lt(lhs, rhs)
    if op == ">":
        return Gt(lhs, rhs)
    if op == "<=":
        return Le(lhs, rhs)
    if op == ">=":
        return Ge(lhs, rhs)
    if op == "!=":
        return Ne(lhs, rhs)
    raise ValueError(f"ไม่รองรับเครื่องหมายอสมการ '{op}'")


def solve_compound_inequality(exprs: List[Any], ops: List[str], input_latex: str) -> Dict[str, Any]:
    all_vars = set()
    for e in exprs:
        all_vars.update(e.free_symbols)
    free_vars = sorted(list(all_vars), key=lambda s: s.name)
    if len(free_vars) > 1:
        raise ValueError("ขณะนี้รองรับอสมการ 1 ตัวแปร")

    rels = [_make_relation_expr(exprs[i], ops[i], exprs[i + 1]) for i in range(len(ops))]

    # Constant inequality (no variables at all, e.g. 2 < 3 or 1 < 5 < 3)
    if len(free_vars) == 0:
        bool_vals = [simplify(r) for r in rels]
        if all(v is S.true or v is True for v in bool_vals):
            ans_latex = "\\text{เป็นจริง}"
            ans_plain = "True"
        elif any(v is S.false or v is False for v in bool_vals):
            ans_latex = "\\text{เป็นเท็จ}"
            ans_plain = "False"
        else:
            raise ValueError("ไม่สามารถประเมินค่าความจริงของอสมการคงตัวนี้ได้")
        return {
            "ok": True,
            "engine": "sympy",
            "inputLatex": input_latex,
            "domain": "algebra",
            "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
            "finalAnswerLatex": ans_latex,
            "finalAnswerPlain": ans_plain,
            "alternativeForms": [],
            "methods": [
                {
                    "id": "inequality-const",
                    "nameTh": "ตรวจสอบอสมการคงตัว",
                    "descriptionTh": "เปรียบเทียบค่าตัวเลขทั้งสองฝั่งของอสมการ",
                    "steps": [
                        make_step(
                            "ineq-c1",
                            "เปรียบเทียบค่าทั้งสองฝั่ง",
                            "ตรวจสอบว่าอสมการเป็นจริงหรือเป็นเท็จ",
                            "อสมการที่ไม่มีตัวแปรจะมีค่าความจริงเป็นจริงหรือเป็นเท็จเสมอ",
                            ans_latex,
                        )
                    ],
                }
            ],
        }

    x = free_vars[0]
    sol_sets = []
    for r in rels:
        simp_r = simplify(r)
        if simp_r is S.true or simp_r is True:
            sol_sets.append(S.Reals)
        elif simp_r is S.false or simp_r is False:
            sol_sets.append(S.EmptySet)
        else:
            sol_sets.append(solveset(r, x, domain=S.Reals))

    sol_set = sol_sets[0]
    for s in sol_sets[1:]:
        sol_set = Intersection(sol_set, s)

    ans_latex = sp_latex(sol_set)
    if sol_set is S.Reals:
        final_latex = f"{sp_latex(x)} \\in \\mathbb{{R}}"
        summary_th = "อสมการเป็นจริงสำหรับทุกจำนวนจริง"
    elif sol_set is S.EmptySet:
        final_latex = "\\emptyset"
        summary_th = "ไม่มีจำนวนจริงที่ทำให้อสมการเป็นจริง"
    else:
        final_latex = f"{sp_latex(x)} \\in {ans_latex}"
        summary_th = (
            "หาช่วงคำตอบของแต่ละอสมการย่อยแล้วนำมาอินเตอร์เซกชันกัน"
            if len(rels) > 1
            else "หาจุดที่ทำให้อสมการเท่ากับ 0 แล้วตรวจสอบเครื่องหมายในแต่ละช่วง"
        )

    steps = [
        make_step(
            "ineq-1",
            "จัดรูปอสมการ" if len(rels) == 1 else "แยกอสมการเชิงประกอบออกเป็นอสมการย่อย",
            "ย้ายพจน์ทั้งหมดมาเปรียบเทียบกับ 0" if len(rels) == 1 else f"แยกเป็น {len(rels)} อสมการที่ต้องเป็นจริงพร้อมกัน",
            "เมื่อคูณหรือหารอสมการด้วยจำนวนลบ ต้องกลับทิศทางเครื่องหมายอสมการเสมอ",
            input_latex,
        ),
        make_step(
            "ineq-2",
            "หาค่าวิกฤตและช่วงคำตอบ",
            summary_th,
            "เขียนคำตอบในรูปเซตช่วง (Interval Notation)",
            final_latex,
        ),
    ]
    return {
        "ok": True,
        "engine": "sympy",
        "inputLatex": input_latex,
        "domain": "algebra",
        "domainLabelTh": DOMAIN_LABELS_TH["algebra"],
        "finalAnswerLatex": final_latex,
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


def solve_inequality(lhs: Any, rhs: Any, op: str, input_latex: str) -> Dict[str, Any]:
    return solve_compound_inequality([lhs, rhs], [op], input_latex)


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


def _split_relations(tokens: List[Token]) -> Tuple[List[List[Token]], List[str]]:
    """Split top-level tokens at every REL token (=, <, >, <=, >=, !=)."""
    segments: List[List[Token]] = []
    ops: List[str] = []
    current: List[Token] = []
    depth = 0
    for t in tokens:
        if t.kind == "DELIM" and t.value in ("(", "{", "["):
            depth += 1
            current.append(t)
        elif t.kind == "DELIM" and t.value in (")", "}", "]"):
            depth = max(0, depth - 1)
            current.append(t)
        elif depth == 0 and t.kind == "REL":
            segments.append(current)
            ops.append(t.value)
            current = []
        else:
            current.append(t)
    segments.append(current)
    return segments, ops


def _is_function_def_lhs(lhs_tokens: List[Token]) -> Optional[str]:
    """Check if LHS tokens match `f(x)`, `g(x)`, `h(x)`, `P(x)`, `Q(x)`."""
    if (
        len(lhs_tokens) == 4
        and lhs_tokens[0].kind == "IDENT"
        and lhs_tokens[0].value in ("f", "g", "h", "P", "Q")
        and lhs_tokens[1].kind == "DELIM"
        and lhs_tokens[1].value == "("
        and lhs_tokens[2].kind == "IDENT"
        and lhs_tokens[2].value == "x"
        and lhs_tokens[3].kind == "DELIM"
        and lhs_tokens[3].value == ")"
    ):
        return lhs_tokens[0].value
    return None


# ---------------------------------------------------------------------------
# 4. Main Entrypoint: solve_latex(latex, angle_mode) -> JSON string
# ---------------------------------------------------------------------------

def solve_latex(raw_latex: str, angle_mode: str = "RAD") -> str:
    norm = normalize_latex(raw_latex)
    display_input_latex = norm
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
                "inputLatex": display_input_latex,
                "angleMode": angle_mode,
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

    def _finalize(res: Dict[str, Any]) -> str:
        res["inputLatex"] = display_input_latex
        res["angleMode"] = angle_mode
        return json.dumps(res, ensure_ascii=False)

    try:
        # 1. Check systems of equations
        sys_parts = _split_top_level_system(norm)
        if sys_parts:
            res = solve_system_of_equations(sys_parts, display_input_latex, angle_mode)
            return _finalize(res)

        tokens = tokenize_latex(norm)
        if not tokens:
            raise ValueError("ไม่พบสัญลักษณ์ทางคณิตศาสตร์")

        # 2. Check matrix / determinant expressions (cross product now handled natively in LatexParser!)
        has_matrix = any(t.kind == "ENV" and t.value.startswith(("pmatrix", "bmatrix", "vmatrix", "matrix")) for t in tokens)
        has_det = any(t.kind == "FUNC" and t.value == "det" for t in tokens)
        if has_matrix or has_det:
            res = solve_matrix_expression(tokens, display_input_latex, angle_mode)
            return _finalize(res)

        # 3. Check relations (=, <, >, <=, >=, !=) including compound inequalities
        segments, ops = _split_relations(tokens)
        if ops:
            if any(not seg for seg in segments):
                raise ValueError("สมการหรืออสมการไม่สมบูรณ์ทั้งฝั่งซ้ายและฝั่งขวา")

            if len(ops) > 1:
                if "=" in ops:
                    raise ValueError("ไม่รองรับเครื่องหมาย '=' หลายตัวในสมการเดียว กรุณาแยกด้วย ';' หรือขึ้นบรรทัดใหม่")
                parsed_segs = []
                for seg in segments:
                    p_seg = LatexParser(seg, angle_mode)
                    parsed_segs.append(p_seg.parse_expression())
                    if p_seg.pos < len(seg):
                        raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")
                res = solve_compound_inequality(parsed_segs, ops, display_input_latex)
                return _finalize(res)

            lhs_tokens, rel_op, rhs_tokens = segments[0], ops[0], segments[1]

            # Check f(x) = ... graphing shortcut before parsing f(x) as f * x
            fn_name = _is_function_def_lhs(lhs_tokens) if rel_op == "=" else None
            if fn_name is not None:
                p_rhs = LatexParser(rhs_tokens, angle_mode)
                rhs = p_rhs.parse_expression()
                if p_rhs.pos < len(rhs_tokens):
                    raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")
                x_sym = Symbol("x", real=True)
                simp_rhs = simplify(rhs)
                graph = build_graph_for_univariate(simp_rhs, label=f"{fn_name}(x) = {sp_latex(simp_rhs)}")
                fact_rhs = factor(simp_rhs)
                res = {
                    "ok": True,
                    "engine": "sympy",
                    "inputLatex": display_input_latex,
                    "domain": "graphing",
                    "domainLabelTh": DOMAIN_LABELS_TH["graphing"],
                    "finalAnswerLatex": f"{fn_name}(x) = {sp_latex(simp_rhs)}",
                    "finalAnswerPlain": f"{fn_name}(x) = {simp_rhs}",
                    "alternativeForms": [{"labelTh": "แยกตัวประกอบ", "latex": f"{fn_name}(x) = {sp_latex(fact_rhs)}"}] if sp_latex(fact_rhs) != sp_latex(simp_rhs) else [],
                    "methods": [
                        {
                            "id": "graph-fn",
                            "nameTh": "วิเคราะห์ฟังก์ชันและกราฟ 2 มิติ",
                            "descriptionTh": "หาจุดตัดแกน X, จุดตัดแกน Y และจุดสูงสุด/ต่ำสุดสัมพัทธ์",
                            "steps": [
                                make_step(
                                    "gr-1",
                                    f"จัดรูปฟังก์ชัน {fn_name}(x)",
                                    "เตรียมฟังก์ชันและหาลักษณะสำคัญบนระนาบพิกัดฉาก",
                                    "จุดตัดแกน Y หาจาก x = 0, จุดตัดแกน X หาจาก f(x) = 0 และจุดวิกฤตหาจาก f'(x) = 0",
                                    f"{fn_name}(x) = {sp_latex(simp_rhs)}",
                                )
                            ],
                        }
                    ],
                    "graph": graph,
                }
                return _finalize(res)

            p_lhs = LatexParser(lhs_tokens, angle_mode)
            p_rhs = LatexParser(rhs_tokens, angle_mode)
            lhs = p_lhs.parse_expression()
            rhs = p_rhs.parse_expression()
            if p_lhs.pos < len(lhs_tokens) or p_rhs.pos < len(rhs_tokens):
                raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")

            # Check y = f(x) graphing shortcut
            y_sym = Symbol("y", real=True)
            x_sym = Symbol("x", real=True)
            if rel_op == "=" and lhs == y_sym and x_sym in rhs.free_symbols and y_sym not in rhs.free_symbols:
                simp_rhs = simplify(rhs)
                graph = build_graph_for_univariate(simp_rhs, label=f"y = {sp_latex(simp_rhs)}")
                fact_rhs = factor(simp_rhs)
                res = {
                    "ok": True,
                    "engine": "sympy",
                    "inputLatex": display_input_latex,
                    "domain": "graphing",
                    "domainLabelTh": DOMAIN_LABELS_TH["graphing"],
                    "finalAnswerLatex": f"y = {sp_latex(simp_rhs)}",
                    "finalAnswerPlain": f"y = {simp_rhs}",
                    "alternativeForms": [{"labelTh": "แยกตัวประกอบ", "latex": f"y = {sp_latex(fact_rhs)}"}] if sp_latex(fact_rhs) != sp_latex(simp_rhs) else [],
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
                return _finalize(res)

            if rel_op == "=":
                res = solve_algebra_equation(lhs, rhs, display_input_latex, angle_mode)
            else:
                res = solve_inequality(lhs, rhs, rel_op, display_input_latex)
            return _finalize(res)

        # 4. General single expression (Calculus / Algebra / Trig & Log / Arithmetic)
        parser = LatexParser(tokens, angle_mode)
        expr = parser.parse_expression()
        if parser.pos < len(tokens):
            raise ValueError("มีสัญลักษณ์ส่วนเกินที่ไม่สามารถแปลความได้")

        if parser.used_calculus or expr.has(sp.Derivative, Integral, Limit, Sum, Product):
            res = solve_calculus(expr, display_input_latex, angle_mode)
            return _finalize(res)

        if expr.free_symbols:
            res = solve_algebra_expression(expr, display_input_latex)
            return _finalize(res)

        res = solve_arithmetic_or_trig(expr, display_input_latex, parser.used_trig_or_log, angle_mode)
        return _finalize(res)

    except ZeroDivisionError:
        err_msg = "ไม่นิยาม (หารด้วยศูนย์ไม่ได้)"
    except sp.NonSquareMatrixError:
        err_msg = "เมทริกซ์สำหรับการดำเนินการนี้ต้องเป็นเมทริกซ์จัตุรัส"
    except sp.ShapeError:
        err_msg = "ขนาดของเมทริกซ์ไม่สอดคล้องกันสำหรับการดำเนินการนี้"
    except Exception as exc:
        err_msg = str(exc) or "รูปแบบสมการไม่ถูกต้อง กรุณาตรวจสอบวงเล็บหรือเครื่องหมาย"

    return json.dumps(
        {
            "ok": False,
            "engine": "sympy",
            "inputLatex": display_input_latex,
            "angleMode": angle_mode,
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
