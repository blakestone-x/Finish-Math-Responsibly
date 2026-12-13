"""Synthetic GnuPG status streams. No keys, external programs or network needed."""
import unittest

from tools.signed_recovery import check_status


PRIMARY = 'A' * 40
SUBKEY = 'B' * 40
GOOD = f"""[GNUPG:] NEWSIG
[GNUPG:] GOODSIG {SUBKEY[-16:]} Example
[GNUPG:] VALIDSIG {SUBKEY} 2026-01-01 1767225600 0 4 0 1 8 00 {PRIMARY}
""".encode()


class SignatureStatusTests(unittest.TestCase):
    def test_pin_primary_even_for_a_signing_subkey(self):
        check_status(GOOD, PRIMARY.lower())
        with self.assertRaises(ValueError):
            check_status(GOOD, SUBKEY)

    def test_refuse_expired_revoked_missing_or_multiple_signatures(self):
        for tag in (b'EXPKEYSIG', b'EXPSIG', b'REVKEYSIG', b'BADSIG', b'ERRSIG'):
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                check_status(GOOD.replace(b'GOODSIG', tag), PRIMARY)
        for status in (b'', GOOD + GOOD, GOOD + b'[GNUPG:] NO_PUBKEY 1234\n',
                       GOOD.split(b'[GNUPG:] VALIDSIG')[0], GOOD + b'malformed\n'):
            with self.subTest(status=status), self.assertRaises(ValueError):
                check_status(status, PRIMARY)

    def test_refuse_text_signatures_weak_digests_and_missing_primary(self):
        for status in (GOOD.replace(b' 00 ', b' 01 '), GOOD.replace(b' 8 ', b' 2 '),
                       GOOD.replace(PRIMARY.encode(), b'')):
            with self.subTest(status=status), self.assertRaises(ValueError):
                check_status(status, PRIMARY)
