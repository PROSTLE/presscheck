"""Independent cross-check of Press Check's colour maths and assignment solver.
colour-science computes sRGB->Lab and CIEDE2000; scipy.optimize.linear_sum_assignment solves the matrices."""
import json, sys, warnings
import numpy as np
import colour
from scipy.optimize import linear_sum_assignment
warnings.filterwarnings("ignore")
d = json.load(open(sys.argv[1]))
lab_err = de_err = end_err = 0.0
D65 = colour.CCS_ILLUMINANTS["CIE 1931 2 Degree Standard Observer"]["D65"]
def lab_of(c):
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(np.array([c["r"], c["g"], c["b"]]) / 255), D65)
for c in d["colours"]:
    end = float(colour.delta_E(lab_of(c["c1"]), lab_of(c["c2"]), method="CIE 2000"))
    end_err = max(end_err, abs(end - c["de"]))
    for key, lab_key in (("c1", "lab1"), ("c2", "lab2")):
        rgb = np.array([c[key]["r"], c[key]["g"], c[key]["b"]]) / 255
        xyz = colour.sRGB_to_XYZ(rgb)
        lab = colour.XYZ_to_Lab(xyz, D65)
        lab_err = max(lab_err, float(np.max(np.abs(lab - np.array([c[lab_key]["L"], c[lab_key]["a"], c[lab_key]["b"]])))))
    ref = float(colour.delta_E(np.array([c["lab1"]["L"], c["lab1"]["a"], c["lab1"]["b"]]), np.array([c["lab2"]["L"], c["lab2"]["a"], c["lab2"]["b"]]), method="CIE 2000"))
    de_err = max(de_err, abs(ref - c["de"]))
mat_err = 0.0
for m in d["matrices"]:
    cost = np.array(m["cost"])
    r, k = linear_sum_assignment(cost)
    mat_err = max(mat_err, abs(float(cost[r, k].sum()) - m["total"]))
print(f"colour pairs: {len(d['colours'])}, max |Lab - colour-science| = {lab_err:.2e}")
print(f"colour pairs: {len(d['colours'])}, max |dE2000 - colour-science| = {de_err:.2e}")
print(f"colour pairs: {len(d['colours'])}, max |dE2000 from sRGB - colour-science end to end| = {end_err:.2e}")
print("  (Lab differs slightly because Press Check uses the CIE D65 white Xn=0.95047, Zn=1.08883; colour-science derives it from xy chromaticity)")
print(f"matrices: {len(d['matrices'])} (1x1 to 25x25), max |total cost - scipy| = {mat_err:.2e}")
ok = lab_err < 0.05 and de_err < 1e-6 and end_err < 0.05 and mat_err < 1e-6
print("PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
