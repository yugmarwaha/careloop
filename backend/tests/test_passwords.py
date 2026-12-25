from app.passwords import verify_password


def test_a_damaged_hash_does_not_verify_and_does_not_raise() -> None:
    assert verify_password("not-a-hash", "anything") is False
