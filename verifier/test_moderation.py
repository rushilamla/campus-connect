import unittest
from moderation_policy import decide, notice_links


class PolicyTests(unittest.TestCase):
    def test_authority(self):
        self.assertEqual(decide("violence", "announcement", True)[0], "rejected")
        self.assertEqual(decide("consequential", "campus", True)[0], "published")
        for channel in ("campus", "reply"):
            self.assertEqual(decide("order", channel, True)[0], "rejected")
        self.assertEqual(decide("order", "announcement", False)[0], "published")

    def test_private_when_uncertain(self):
        for category in ("uncertain", "consequential"):
            self.assertEqual(decide(category, "campus", False)[0], "rejected")
        self.assertEqual(decide("ordinary", "campus", False)[0], "published")

    def test_links(self):
        notices = {"abc": {"id": "abc", "created_at": "2026-11-01", "body": "Office hours"}}
        found, missing = notice_links("Where is the notice? /post/abc", "https://campus.example", notices)
        self.assertEqual(found[0]["date"], "2026-11-01")
        self.assertFalse(missing)
        for link in ("https://other.example/post/abc", "/post/removed"):
            self.assertTrue(notice_links(link, "https://campus.example", notices)[1])
        self.assertEqual(decide("ordinary", "campus", False, True)[0], "rejected")


if __name__ == "__main__":
    unittest.main()
