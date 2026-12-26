from evaluation.checks import Checks


def test_no_checks_is_a_scorer_error_not_a_pass() -> None:
    outcome = Checks().outcome()
    assert (outcome.passed, outcome.score) == (False, 0.0)
    assert outcome.notes == "No check ran, so nothing was tested."
