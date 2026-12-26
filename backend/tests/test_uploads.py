from app.uploads import display_name


def test_the_shown_name_drops_folders() -> None:
    for sent, shown in [
        ("labs_1020.pdf", "labs_1020.pdf"),
        ("../../etc/passwd", "passwd"),
        ("C:\\Users\\nurse\\Desktop\\rx.jpg", "rx.jpg"),
        ("  spaced.pdf  ", "spaced.pdf"),
        ("rx\r\nSet-Cookie: x.pdf", "rxSet-Cookie: x.pdf"),
        ("\x1b[31mred.pdf", "[31mred.pdf"),
        ("", "unnamed file"),
        (None, "unnamed file"),
        ("x" * 300 + ".pdf", "x" * 255),
    ]:
        assert display_name(sent) == shown
