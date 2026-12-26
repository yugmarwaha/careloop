from app.chunks import MAX_WORDS, split_page


def words(text: str) -> list[str]:
    return text.split()


def lines(count: int, words_per_line: int, word: str = "word") -> str:
    return "\n".join(" ".join([f"{word}{n}"] * words_per_line) for n in range(count))


def test_a_long_page_breaks_at_line_ends_and_keeps_every_word_in_order() -> None:
    page = lines(count=12, words_per_line=40)  # 480 words

    chunks = split_page(page)

    assert len(chunks) == 2
    assert all(len(words(c)) <= MAX_WORDS for c in chunks)
    assert [w for c in chunks for w in words(c)] == words(page)
    # No line is cut in two: every chunk is whole lines of the page.
    page_lines = page.splitlines()
    assert all(line in page_lines for c in chunks for line in c.splitlines())
