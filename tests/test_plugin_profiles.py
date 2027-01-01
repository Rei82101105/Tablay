"""Check the independent package oracle without running a browser."""
import unittest

from plugin_profiles import features


class ProfileFeatures(unittest.TestCase):
    def test_shared_transitive_dependencies_enable_their_surfaces_once(self):
        specs = {
            'suite': {'requires': ['reader', 'helper']},
            'reader': {'requires': ['directory', 'bookmarks'], 'community': True, 'layout': 'reader'},
            'helper': {'requires': ['bookmarks']},
            'directory': {'requires': [], 'layout': 'directory'},
            'bookmarks': {'requires': []},
            'clock': {'requires': []},
        }
        active, flags, layouts = features(specs, ['suite'])
        self.assertEqual(active, {'suite', 'reader', 'helper', 'directory', 'bookmarks'})
        self.assertEqual(layouts, {'reader', 'directory'})
        self.assertEqual(flags, active | {'desktops', 'workspace', 'folders', 'community', 'bar'})


if __name__ == '__main__':
    unittest.main()
