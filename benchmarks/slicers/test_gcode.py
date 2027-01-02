import unittest

from gcode import inspect_gcode, intrudes_on_bore, native_estimates


class GcodeTest(unittest.TestCase):
    def test_cura_uses_final_diagnostics_instead_of_placeholder_header(self):
        header = ";TIME:6666\n;Filament used: 0m\n"
        self.assertEqual(native_estimates(header, "cura", "Print time (s): 90\nFilament used: 1.25m\n"), (90, 1250))

    def test_prusa_reads_the_normal_mode_and_millimeters(self):
        footer = "; filament used [mm] = 1715.3\n; estimated printing time (normal mode) = 1h 12m 3s\n"
        self.assertEqual(native_estimates(footer, "prusa", ""), (4323, 1715.3))

    def test_extrusion_restore_does_not_count_as_new_filament(self):
        model = {"model": "test", "boundsMm": {"min": [10, 10, 0], "max": [20, 20, 0.2]}}
        data = b"""G21
G90
M82
G28
M109 S205
M190 S60
G92 E0
G1 F1000 X10 Y10 Z0.2
G1 E-0.8
G1 E0
;TYPE:External perimeter
G1 X20 Y20 E1
M104 S0
M140 S0
M84
"""
        result = inspect_gcode(data, "cura", model, "Print time (s): 10\nFilament used: 0.001m\n")
        self.assertEqual(result["toolpath_check"], "pass")
        self.assertEqual(result["deposition_filament_mm"], 1)
        off_bed = inspect_gcode(data.replace(b"X20", b"X230"), "cura", model,
                                 "Print time (s): 10\nFilament used: 0.001m\n")
        self.assertEqual(off_bed["toolpath_check"], "fail")

    def test_support_can_use_an_independent_layer_height(self):
        model = {"model": "test", "boundsMm": {"min": [10, 10, 0], "max": [20, 20, 0.4]}}
        program = b"""G21
G90
M82
G28
M109 S205
M190 S60
G1 F1000 X10 Y10 Z0.2
;TYPE:External perimeter
G1 X20 Y20 E1
G1 Z0.3
;TYPE:Support material
G1 X10 Y10 E2
G1 Z0.4
;TYPE:External perimeter
G1 X20 Y20 E3
M104 S0
M140 S0
M84
"""
        result = inspect_gcode(program, "cura", model, "Print time (s): 10\nFilament used: 0.003m\n")
        self.assertEqual((result["toolpath_check"], result["model_layers"], result["support_layers"]), ("pass", 2, 1))

    def test_bores_detect_crossing_segments_and_ignore_clear_perimeters(self):
        self.assertTrue(intrudes_on_bore("two-through-holes", [90, 113, 4], [110, 113, 4]))
        self.assertFalse(intrudes_on_bore("two-through-holes", [90, 120, 4], [110, 120, 4]))
        self.assertTrue(intrudes_on_bore("mechanical-bracket", [90, 103, 21.1], [98, 105, 21.1]))
        self.assertFalse(intrudes_on_bore("mechanical-bracket", [90, 103, 27], [98, 105, 27]))


if __name__ == "__main__":
    unittest.main()
