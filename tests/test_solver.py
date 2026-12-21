import json
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "src", "engine")))
import solver


class TestMathCraftSolver(unittest.TestCase):
    def solve(self, latex: str, angle_mode: str = "RAD"):
        return json.loads(solver.solve_latex(latex, angle_mode))

    def assertValidSteps(self, res):
        self.assertTrue(res["ok"], f"Expected ok=True, got error: {res.get('errorTh')}")
        self.assertGreaterEqual(len(res["methods"]), 1)
        for m in res["methods"]:
            self.assertGreaterEqual(len(m["steps"]), 1)
            for s in m["steps"]:
                self.assertTrue(s["titleTh"].strip())
                self.assertTrue(s["summaryTh"].strip())
                self.assertTrue(s["detailRuleTh"].strip())
                self.assertTrue(s["expressionLatex"].strip())

    def test_1_arithmetic_fractions_and_roots(self):
        r1 = self.solve(r"\frac{3}{4} + \frac{5}{6}")
        self.assertValidSteps(r1)
        self.assertEqual(r1["domain"], "arithmetic")
        self.assertEqual(r1["finalAnswerPlain"], "19/12")

        r2 = self.solve(r"\sqrt{72}")
        self.assertValidSteps(r2)
        self.assertEqual(r2["finalAnswerPlain"], "6*sqrt(2)")

        r3 = self.solve(r"2^3 + |{-5}|")
        self.assertValidSteps(r3)
        self.assertEqual(r3["finalAnswerPlain"], "13")

    def test_2_algebra_linear_quadratic_system_factoring(self):
        r_lin = self.solve(r"3x - 7 = 11")
        self.assertValidSteps(r_lin)
        self.assertEqual(r_lin["domain"], "algebra")
        self.assertEqual(r_lin["finalAnswerPlain"], "x = 6")

        r_quad = self.solve(r"x^2 - 5x + 6 = 0")
        self.assertValidSteps(r_quad)
        self.assertGreaterEqual(len(r_quad["methods"]), 2)
        method_ids = {m["id"] for m in r_quad["methods"]}
        self.assertIn("factoring", method_ids)
        self.assertIn("quadratic-formula", method_ids)
        self.assertIn("2", r_quad["finalAnswerPlain"])
        self.assertIn("3", r_quad["finalAnswerPlain"])

        r_complex = self.solve(r"x^2 + 2x + 5 = 0")
        self.assertValidSteps(r_complex)
        self.assertIn("I", r_complex["finalAnswerPlain"])

        r_sys = self.solve(r"2x + y = 7; x - y = 2")
        self.assertValidSteps(r_sys)
        self.assertIn("x = 3", r_sys["finalAnswerPlain"])
        self.assertIn("y = 1", r_sys["finalAnswerPlain"])
        self.assertIsNotNone(r_sys.get("graph"))

        r_fac = self.solve(r"x^2 - 9")
        self.assertValidSteps(r_fac)
        self.assertEqual(r_fac["finalAnswerPlain"], "(x - 3)*(x + 3)")

    def test_3_trig_and_log(self):
        r_deg = self.solve(r"\sin(30)", "DEG")
        self.assertValidSteps(r_deg)
        self.assertEqual(r_deg["domain"], "trig_log")
        self.assertEqual(r_deg["finalAnswerPlain"], "1/2")

        r_rad = self.solve(r"\sin(\frac{\pi}{6})", "RAD")
        self.assertValidSteps(r_rad)
        self.assertEqual(r_rad["finalAnswerPlain"], "1/2")

        r_log2 = self.solve(r"\log_{2}(8)")
        self.assertValidSteps(r_log2)
        self.assertEqual(r_log2["finalAnswerPlain"], "3")

        r_ln = self.solve(r"\ln(e^3)")
        self.assertValidSteps(r_ln)
        self.assertEqual(r_ln["finalAnswerPlain"], "3")

    def test_4_calculus_deriv_integral_limit(self):
        r_diff = self.solve(r"\frac{d}{dx}(x^3 - 3x^2 + 2)")
        self.assertValidSteps(r_diff)
        self.assertEqual(r_diff["domain"], "calculus")
        self.assertEqual(r_diff["finalAnswerPlain"], "3*x*(x - 2)")
        self.assertIsNotNone(r_diff.get("graph"))

        r_indef = self.solve(r"\int (2x + 3)\,dx")
        self.assertValidSteps(r_indef)
        self.assertIn("+ C", r_indef["finalAnswerPlain"])

        r_def = self.solve(r"\int_{0}^{2} 3x^2\,dx")
        self.assertValidSteps(r_def)
        self.assertEqual(r_def["finalAnswerPlain"], "8")

        r_lim1 = self.solve(r"\lim_{x \to 0} \frac{\sin(x)}{x}")
        self.assertValidSteps(r_lim1)
        self.assertEqual(r_lim1["finalAnswerPlain"], "1")

        r_lim2 = self.solve(r"\lim_{x \to \infty} \frac{2x^2 + 1}{x^2 - 3}")
        self.assertValidSteps(r_lim2)
        self.assertEqual(r_lim2["finalAnswerPlain"], "2")

    def test_5_graphing_points(self):
        r_graph = self.solve(r"x^2 - 4")
        self.assertValidSteps(r_graph)
        g = r_graph.get("graph")
        self.assertIsNotNone(g)
        self.assertGreaterEqual(len(g["curves"]), 1)
        kinds = {p["kind"] for p in g["points"]}
        self.assertIn("root", kinds)
        self.assertIn("y_intercept", kinds)

    def test_6_matrices_and_vectors(self):
        r_det2 = self.solve(r"\det\begin{pmatrix} 2 & 3 \\ 1 & 4 \end{pmatrix}")
        self.assertValidSteps(r_det2)
        self.assertEqual(r_det2["domain"], "matrix_vector")
        self.assertEqual(r_det2["finalAnswerPlain"], "5")

        r_det3 = self.solve(r"\det\begin{pmatrix} 1 & 2 & 3 \\ 0 & 1 & 4 \\ 5 & 6 & 0 \end{pmatrix}")
        self.assertValidSteps(r_det3)
        self.assertEqual(r_det3["finalAnswerPlain"], "1")

        r_add = self.solve(r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} + \begin{pmatrix} 5 & 6 \\ 7 & 8 \end{pmatrix}")
        self.assertValidSteps(r_add)
        self.assertEqual(r_add["finalAnswerPlain"], "[[6, 8], [10, 12]]")

        r_inv = self.solve(r"\begin{pmatrix} 4 & 7 \\ 2 & 6 \end{pmatrix}^{-1}")
        self.assertValidSteps(r_inv)
        self.assertIn("3/5", r_inv["finalAnswerPlain"])

        r_sing = self.solve(r"\begin{pmatrix} 1 & 2 \\ 2 & 4 \end{pmatrix}^{-1}")
        self.assertFalse(r_sing["ok"])
        self.assertIn("เอกฐาน", r_sing["errorTh"])

        r_dot = self.solve(r"\begin{pmatrix} 1 \\ 2 \\ 3 \end{pmatrix} \cdot \begin{pmatrix} 4 \\ 5 \\ 6 \end{pmatrix}")
        self.assertValidSteps(r_dot)
        self.assertEqual(r_dot["finalAnswerPlain"], "32")

        r_cross = self.solve(r"\begin{pmatrix} 1 \\ 0 \\ 0 \end{pmatrix} \times \begin{pmatrix} 0 \\ 1 \\ 0 \end{pmatrix}")
        self.assertValidSteps(r_cross)
        self.assertEqual(r_cross["finalAnswerPlain"], "[[0], [0], [1]]")

    def test_7_extended_keypad_symbols(self):
        self.assertEqual(self.solve(r"2^3")["finalAnswerPlain"], "8")
        self.assertEqual(self.solve(r"\sqrt[3]{27}")["finalAnswerPlain"], "3")
        self.assertEqual(self.solve(r"[2+3]*4")["finalAnswerPlain"], "20")
        self.assertEqual(self.solve(r"\binom{5}{2}")["finalAnswerPlain"], "10")
        self.assertEqual(self.solve(r"50\%")["finalAnswerPlain"], "1/2")
        self.assertEqual(self.solve(r"\exp(0)")["finalAnswerPlain"], "1")
        self.assertEqual(self.solve(r"\sinh(0)")["finalAnswerPlain"], "0")
        self.assertEqual(self.solve(r"\sin(30^{\circ})", "RAD")["finalAnswerPlain"], "1/2")
        self.assertEqual(self.solve(r"\sin(30^{\circ})", "DEG")["finalAnswerPlain"], "1/2")

    def test_8_mixed_fractions_cases_and_alt_forms(self):
        r_mix = self.solve(r"1\:\frac{2}{3} + \frac{1}{3}")
        self.assertEqual(r_mix["finalAnswerPlain"], "2")

        r_neg_mix = self.solve(r"-2\:\frac{1}{2}")
        self.assertEqual(r_neg_mix["finalAnswerPlain"], "-5/2")

        r_cases = self.solve(r"\begin{cases} 2x + y = 7 \\ x - y = 2 \end{cases}")
        self.assertValidSteps(r_cases)
        self.assertIn("x = 3", r_cases["finalAnswerPlain"])
        self.assertIn("y = 1", r_cases["finalAnswerPlain"])
        self.assertTrue(any(a["labelTh"] == "คู่อันดับ" for a in r_cases["alternativeForms"]))

        r_cases_single = self.solve(r"\begin{cases} 3x - 6 = 0 \\ \end{cases}")
        self.assertValidSteps(r_cases_single)
        self.assertEqual(r_cases_single["finalAnswerPlain"], "x = 2")

        r_lin_mix = self.solve(r"-5x + 6 = 0")
        self.assertValidSteps(r_lin_mix)
        alt_labels = {a["labelTh"] for a in r_lin_mix["alternativeForms"]}
        self.assertIn("จำนวนคละ", alt_labels)
        self.assertIn("ทศนิยม", alt_labels)

    def test_9_general_equations_and_function_defs(self):
        r_cubic = self.solve(r"x^3 - 8 = 0")
        self.assertValidSteps(r_cubic)
        self.assertIn("x = 2", r_cubic["finalAnswerPlain"])

        r_trig_rad = self.solve(r"\sin(x) = \frac{1}{2}", "RAD")
        self.assertValidSteps(r_trig_rad)
        self.assertIn("pi/6", r_trig_rad["finalAnswerPlain"])

        r_trig_deg = self.solve(r"\sin(x) = \frac{1}{2}", "DEG")
        self.assertValidSteps(r_trig_deg)
        self.assertIn("30", r_trig_deg["finalAnswerPlain"])

        r_exp = self.solve(r"2^x = 8")
        self.assertValidSteps(r_exp)
        self.assertEqual(r_exp["finalAnswerPlain"], "x = 3")

        r_ln = self.solve(r"\ln(x) = 2")
        self.assertValidSteps(r_ln)
        self.assertIn("exp(2)", r_ln["finalAnswerPlain"])

        r_rat = self.solve(r"\frac{1}{x} = 2")
        self.assertValidSteps(r_rat)
        self.assertEqual(r_rat["finalAnswerPlain"], "x = 1/2")

        r_abs = self.solve(r"|x - 1| = 3")
        self.assertValidSteps(r_abs)
        self.assertIn("-2", r_abs["finalAnswerPlain"])
        self.assertIn("4", r_abs["finalAnswerPlain"])

        r_multi = self.solve(r"x + y = 5")
        self.assertValidSteps(r_multi)
        self.assertEqual(r_multi["finalAnswerPlain"], "x = 5 - y")

        r_fn = self.solve(r"f(x) = x^2 - 4")
        self.assertValidSteps(r_fn)
        self.assertEqual(r_fn["domain"], "graphing")
        self.assertIsNotNone(r_fn.get("graph"))

        # Complex quadratic should not crash on disc >= 0
        r_cquad = self.solve(r"x^2 + (1+i)x + 1 = 0")
        self.assertValidSteps(r_cquad)

        # Extraneous root check
        r_ext = self.solve(r"\frac{x^2 - 1}{x - 1} = 2")
        self.assertValidSteps(r_ext)
        self.assertEqual(r_ext["finalAnswerPlain"], "No solution")

        # Quadratic formula step should render -(-5), never --5
        r_q = self.solve(r"x^2 - 5x + 6 = 0")
        qf_method = next(m for m in r_q["methods"] if m["id"] == "quadratic-formula")
        self.assertNotIn("--5", qf_method["steps"][2]["expressionLatex"])
        self.assertIn("-(-5)", qf_method["steps"][2]["expressionLatex"])

    def test_10_graphs_with_pi_and_trig_in_deg_mode(self):
        r_sin_deg = self.solve(r"y = \sin(x)", "DEG")
        self.assertValidSteps(r_sin_deg)
        self.assertIsNotNone(r_sin_deg.get("graph"))
        self.assertIn("Math.PI", r_sin_deg["graph"]["curves"][0]["exprJs"])

        r_pi = self.solve(r"y = \pi x^2", "RAD")
        self.assertValidSteps(r_pi)
        self.assertIsNotNone(r_pi.get("graph"))
        self.assertIn("Math.PI", r_pi["graph"]["curves"][0]["exprJs"])

        for fn in (r"\cot(x)", r"\sec(x)", r"\csc(x)"):
            r_fn = self.solve(f"y = {fn}", "DEG")
            self.assertValidSteps(r_fn)
            self.assertIsNotNone(r_fn.get("graph"), f"Missing graph for y = {fn}")

        # Transcendental curve should stay fast and produce valid graph
        r_sinc = self.solve(r"y = \frac{\sin(x)}{x}", "RAD")
        self.assertValidSteps(r_sinc)
        self.assertIsNotNone(r_sinc.get("graph"))

    def test_11_bound_variables_and_calculus_edge_cases(self):
        self.assertEqual(self.solve(r"\sum_{i=1}^{5} i^2")["finalAnswerPlain"], "55")
        self.assertEqual(self.solve(r"\sum_{i=1}^{10} i")["finalAnswerPlain"], "55")
        self.assertEqual(self.solve(r"\prod_{i=1}^{5} i")["finalAnswerPlain"], "120")
        self.assertEqual(self.solve(r"\frac{d}{di}(i^2)")["finalAnswerPlain"], "2*i")
        self.assertEqual(self.solve(r"\int i \, di")["finalAnswerPlain"], "i**2/2 + C")
        # Free i remains imaginary unit
        self.assertEqual(self.solve(r"i^2")["finalAnswerPlain"], "-1")

        # Unparenthesized derivatives and \frac{d}{dx+1}
        self.assertEqual(self.solve(r"\frac{d}{dx} x^2")["finalAnswerPlain"], "2*x")
        self.assertEqual(self.solve(r"\frac{d}{dx} 2x")["finalAnswerPlain"], "2")
        r_non_deriv = self.solve(r"\frac{d}{dx + 1}")
        self.assertValidSteps(r_non_deriv)
        self.assertEqual(r_non_deriv["domain"], "algebra")

        # \int \frac{dx}{x} and ln_notation
        r_int_ln = self.solve(r"\int \frac{dx}{x}")
        self.assertValidSteps(r_int_ln)
        self.assertIn(r"\ln", r_int_ln["finalAnswerLatex"])

        # Improper / singular definite integral steps avoid NaN
        r_def_ln = self.solve(r"\int_{0}^{1} \ln(x) dx")
        self.assertValidSteps(r_def_ln)
        self.assertEqual(r_def_ln["finalAnswerPlain"], "-1")
        for st in r_def_ln["methods"][0]["steps"]:
            self.assertNotIn("NaN", st["expressionLatex"])

        # DEG mode note in calculus trig
        r_lim_deg = self.solve(r"\lim_{x \to 0} \frac{\sin(x)}{x}", "DEG")
        self.assertValidSteps(r_lim_deg)
        self.assertIn("DEG", r_lim_deg["methods"][0]["steps"][0]["summaryTh"])

    def test_12_compound_inequalities_relations_and_strict_parsing(self):
        r_comp1 = self.solve(r"1 < x < 5")
        self.assertValidSteps(r_comp1)
        self.assertEqual(r_comp1["finalAnswerPlain"], "Interval.open(1, 5)")

        r_comp2 = self.solve(r"-2 \le x \le 3")
        self.assertValidSteps(r_comp2)
        self.assertEqual(r_comp2["finalAnswerPlain"], "Interval(-2, 3)")

        # Constant / tautological inequalities
        self.assertEqual(self.solve(r"x + 1 < x + 2")["finalAnswerLatex"], r"x \in \mathbb{R}")
        self.assertEqual(self.solve(r"x + 1 > x + 2")["finalAnswerLatex"], r"\emptyset")
        self.assertEqual(self.solve(r"2 < 3")["finalAnswerPlain"], "True")
        self.assertEqual(self.solve(r"5 < 3")["finalAnswerPlain"], "False")

        # Chained equality and trailing tokens must be rejected
        self.assertFalse(self.solve(r"x + 1 = 2 = 3")["ok"])
        self.assertFalse(self.solve(r"x + 1 = 2)")["ok"])
        self.assertFalse(
            self.solve(r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} = \begin{pmatrix} 5 & 6 \\ 7 & 8 \end{pmatrix}")["ok"]
        )

    def test_13_matrices_systems_mixed_fractions_and_parser_polish(self):
        # Unbraced & nested mixed fractions and unbraced frac/sqrt/log
        self.assertEqual(self.solve(r"2\:\frac12")["finalAnswerPlain"], "5/2")
        self.assertEqual(self.solve(r"-2\:\frac12")["finalAnswerPlain"], "-5/2")
        self.assertEqual(self.solve(r"1\:\frac{\sqrt{4}}{3}")["finalAnswerPlain"], "5/3")
        self.assertEqual(self.solve(r"\frac12 + \frac13")["finalAnswerPlain"], "5/6")
        self.assertEqual(self.solve(r"\sqrt9 + \log_2(8)")["finalAnswerPlain"], "6")

        # Matrix cells with \times, cross product precedence, unbraced ^T, Matrix/scalar, non-square vmatrix
        self.assertEqual(
            self.solve(r"\begin{pmatrix} 2 \times 3 & 1 \\ 0 & 4 \end{pmatrix}")["finalAnswerPlain"],
            "[[6, 1], [0, 4]]",
        )
        self.assertEqual(
            self.solve(
                r"\begin{pmatrix} 1 \\ 0 \\ 0 \end{pmatrix} \times \begin{pmatrix} 0 \\ 1 \\ 0 \end{pmatrix} + \begin{pmatrix} 1 \\ 1 \\ 1 \end{pmatrix}"
            )["finalAnswerPlain"],
            "[[1], [1], [2]]",
        )
        self.assertEqual(
            self.solve(r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}^T")["finalAnswerPlain"],
            "[[1, 3], [2, 4]]",
        )
        self.assertEqual(
            self.solve(r"\begin{pmatrix} 2 & 4 \\ 6 & 8 \end{pmatrix} / 2")["finalAnswerPlain"],
            "[[1, 2], [3, 4]]",
        )
        r_nsq = self.solve(r"\begin{vmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \end{vmatrix}")
        self.assertFalse(r_nsq["ok"])
        self.assertIn("จัตุรัส", r_nsq["errorTh"])

        # Nonlinear system returns ALL solutions
        r_nonlin = self.solve(r"y = x^2; y = x + 2")
        self.assertValidSteps(r_nonlin)
        self.assertIn("-1", r_nonlin["finalAnswerPlain"])
        self.assertIn("2", r_nonlin["finalAnswerPlain"])
        self.assertIn("4", r_nonlin["finalAnswerPlain"])

        # \left\{\begin{cases}...\right. and single-line cases preserving inputLatex
        r_wrapped_cases = self.solve(r"\left\{\begin{cases} 2x + y = 7 \\ x - y = 2 \end{cases}\right.")
        self.assertValidSteps(r_wrapped_cases)
        self.assertIn("x = 3", r_wrapped_cases["finalAnswerPlain"])

        r_single_cases = self.solve(r"\begin{cases} 3x - 6 = 0 \\ \end{cases}")
        self.assertValidSteps(r_single_cases)
        self.assertIn(r"\begin{cases}", r_single_cases["inputLatex"])

        # Real odd roots, unknown commands rejected, 2!^3, |-2||-3|, \sin -x, no duplicate alts
        self.assertEqual(self.solve(r"\sqrt[3]{-8}")["finalAnswerPlain"], "-2")
        self.assertFalse(self.solve(r"5 \pm 3")["ok"])
        self.assertFalse(self.solve(r"\frac{\partial}{\partial x}(x^2)")["ok"])
        self.assertEqual(self.solve(r"2!^3")["finalAnswerPlain"], "8")
        self.assertEqual(self.solve(r"2^3!")["finalAnswerPlain"], "64")
        self.assertEqual(self.solve(r"|-2||-3|")["finalAnswerPlain"], "6")
        self.assertEqual(self.solve(r"\sin -x")["finalAnswerPlain"], "-sin(x)")

        r_expr = self.solve(r"x^2 - 4")
        alt_latexes = [a["latex"] for a in r_expr["alternativeForms"]]
        self.assertNotIn(r_expr["finalAnswerLatex"], alt_latexes)

    def test_14_audit_bug_fixes_all_9_groups(self):
        # 1 & 3. \operatorname{\mathrm{...}} unwrapped to \operatorname{...} (KaTeX-safe) for all 12 keypad functions
        op_cases = [
            (r"\operatorname{\mathrm{arccot}}(1)", "DEG", "45"),
            (r"\operatorname{\mathrm{arcsec}}(2)", "DEG", "60"),
            (r"\operatorname{\mathrm{arccsc}}(2)", "DEG", "30"),
            (r"\operatorname{\mathrm{coth}}(1)", "DEG", "coth(1)"),
            (r"\operatorname{\mathrm{sech}}(0)", "DEG", "1"),
            (r"\operatorname{\mathrm{csch}}(1)", "DEG", "csch(1)"),
            (r"\operatorname{\mathrm{arsinh}}(1)", "DEG", None),
            (r"\operatorname{\mathrm{arcosh}}(2)", "DEG", "acosh(2)"),
            (r"\operatorname{\mathrm{artanh}}(0.5)", "DEG", "atanh(1/2)"),
            (r"\operatorname{\mathrm{arcoth}}(2)", "DEG", "acoth(2)"),
            (r"\operatorname{\mathrm{arsech}}(0.5)", "DEG", "asech(1/2)"),
            (r"\operatorname{\mathrm{arcsch}}(1)", "DEG", None),
        ]
        for raw_latex, mode, expected_plain in op_cases:
            res = self.solve(raw_latex, mode)
            self.assertValidSteps(res)
            self.assertIn(r"\operatorname{", res["inputLatex"])
            self.assertNotIn(r"\mathrm{", res["inputLatex"])
            if expected_plain is not None:
                self.assertEqual(res["finalAnswerPlain"], expected_plain)

        # 2. Unbraced \binom from MathLive
        self.assertEqual(self.solve(r"\binom42")["finalAnswerPlain"], "6")
        self.assertEqual(self.solve(r"\binom{10}3")["finalAnswerPlain"], "120")
        self.assertEqual(self.solve(r"\binom4{10}")["finalAnswerPlain"], "0")
        self.assertEqual(solver.normalize_latex(r"\binom42"), r"\binom{4}{2}")

        # 4. Undefined / pole / domain-error arithmetic returns ok=False with Thai errorTh
        for div0 in (r"\frac{1}{0}", r"\frac{0}{0}", r"0^{-1}"):
            r = self.solve(div0)
            self.assertFalse(r["ok"], f"Expected ok=False for {div0}")
            self.assertIn("ไม่นิยาม", r["errorTh"])

        for dom_err, mode in [
            (r"\log_{1}(5)", "RAD"),
            (r"\log(0)", "RAD"),
            (r"\ln(0)", "RAD"),
            (r"(-1)!", "RAD"),
            (r"\tan(90^{\circ})", "DEG"),
            (r"\tan(\frac{\pi}{2})", "RAD"),
            (r"\cot(0^{\circ})", "DEG"),
            (r"\sec(90^{\circ})", "DEG"),
            (r"\csc(0^{\circ})", "DEG"),
        ]:
            r = self.solve(dom_err, mode)
            self.assertFalse(r["ok"], f"Expected ok=False for {dom_err}")
            self.assertIn("ไม่นิยาม", r["errorTh"])

        # 4b. Two-sided limit DNE when left != right
        r_dne = self.solve(r"\lim_{x \to 0} \frac{1}{x}")
        self.assertValidSteps(r_dne)
        self.assertEqual(r_dne["finalAnswerPlain"], "DNE")
        self.assertIn("DNE", r_dne["finalAnswerLatex"])

        # 5. Periodic trig solutions in [0°, 360°) / [0, 2π)
        r_sin2x = self.solve(r"\sin(2x) = 1", "DEG")
        self.assertValidSteps(r_sin2x)
        self.assertEqual(r_sin2x["finalAnswerPlain"], "x = 45, x = 225")

        r_tanx = self.solve(r"\tan(x) = 1", "DEG")
        self.assertValidSteps(r_tanx)
        self.assertEqual(r_tanx["finalAnswerPlain"], "x = 45, x = 225")

        r_sin_deg = self.solve(r"\sin(x) = \frac{1}{2}", "DEG")
        self.assertValidSteps(r_sin_deg)
        self.assertEqual(r_sin_deg["finalAnswerPlain"], "x = 30, x = 150")

        r_sin_rad = self.solve(r"\sin(x) = \frac{1}{2}", "RAD")
        self.assertValidSteps(r_sin_rad)
        self.assertEqual(r_sin_rad["finalAnswerPlain"], "x = pi/6, x = 5*pi/6")

        # 6. No real solution instead of "No closed-form solution"
        for no_real_eq in (r"\sqrt{x} = -2", r"|x| = -1", r"\cos(x) = 2", r"e^{x} = -1"):
            r_nr = self.solve(no_real_eq)
            self.assertValidSteps(r_nr)
            self.assertEqual(r_nr["finalAnswerPlain"], "No real solution")
            self.assertIn("ไม่มีคำตอบในจำนวนจริง", r_nr["finalAnswerLatex"])

        # 7. Friendly Thai matrix dimension mismatch & non-3D cross product errors
        r_mm = self.solve(r"\begin{pmatrix}1&2\\3&4\end{pmatrix} + \begin{pmatrix}1&2&3\\4&5&6\end{pmatrix}")
        self.assertFalse(r_mm["ok"])
        self.assertIn("ขนาดของเมทริกซ์ไม่สอดคล้องกัน", r_mm["errorTh"])
        self.assertNotIn("Matrix size mismatch", r_mm["errorTh"])

        r_2dcross = self.solve(r"\begin{pmatrix}1\\2\end{pmatrix} \times \begin{pmatrix}3\\4\end{pmatrix}")
        self.assertFalse(r_2dcross["ok"])
        self.assertIn("3 มิติ", r_2dcross["errorTh"])

        # 8. Complex roots in alternativeForms for degree >= 3 & real odd fractional powers
        r_cub = self.solve(r"x^3 - 8 = 0")
        self.assertValidSteps(r_cub)
        self.assertEqual(r_cub["finalAnswerPlain"], "x = 2")
        self.assertTrue(any(a["labelTh"] == "รวมรากเชิงซ้อน" for a in r_cub["alternativeForms"]))

        r_quart = self.solve(r"x^4 - 1 = 0")
        self.assertValidSteps(r_quart)
        self.assertEqual(r_quart["finalAnswerPlain"], "x = -1, x = 1")
        self.assertTrue(any(a["labelTh"] == "รวมรากเชิงซ้อน" for a in r_quart["alternativeForms"]))

        r_odd_pow = self.solve(r"(-8)^{\frac{1}{3}}")
        self.assertValidSteps(r_odd_pow)
        self.assertEqual(r_odd_pow["finalAnswerPlain"], "-2")


if __name__ == "__main__":
    unittest.main()
