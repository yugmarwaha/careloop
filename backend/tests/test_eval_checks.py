from evaluation.checks import Checks


def test_every_check_holding_passes_with_a_score_of_one() -> None:
    checks = Checks()
    checks.expect(True, "never shown")
    checks.expect(True, "never shown")

    outcome = checks.outcome()

    assert (outcome.passed, outcome.score) == (True, 1.0)
    assert outcome.notes == "All 2 checks held."


def test_one_failed_check_fails_the_case_and_is_named() -> None:
    checks = Checks()
    checks.expect(True, "never shown")
    checks.expect(False, "The document ended done, not failed.")
    checks.expect(False, "2 facts were stored, not 0.")

    outcome = checks.outcome()

    assert (outcome.passed, outcome.score) == (False, 0.333)
    assert outcome.notes == ("1 of 3 checks held. The document ended done, not failed. "
                             "2 facts were stored, not 0.")


def test_expect_returns_whether_the_check_held() -> None:
    checks = Checks()
    assert checks.expect(True, "x") is True
    assert checks.expect(False, "y") is False


def test_no_checks_is_a_scorer_error_not_a_pass() -> None:
    outcome = Checks().outcome()
    assert (outcome.passed, outcome.score) == (False, 0.0)
    assert outcome.notes == "No check ran, so nothing was tested."
