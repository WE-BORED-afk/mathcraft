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


if __name__ == "__main__":
    unittest.main()
