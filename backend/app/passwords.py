"""Password hashing: the one place that knows the algorithm (Argon2id).

The database stores only `hash_password()`'s output, which carries its own salt and
cost settings, so a later change of cost still verifies the old hashes.
"""

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(stored_hash: str, password: str) -> bool:
    """True only for the right password. A wrong password or a damaged hash is False,
    never an exception, so sign-in has one failure path and leaks nothing."""
    try:
        return _hasher.verify(stored_hash, password)
    except (VerificationError, InvalidHashError):
        return False
