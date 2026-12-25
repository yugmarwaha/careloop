from build import icon, shell

# Names, MRNs, birth dates and sex from data/labels.json; ages on 2 Dec 2026.
# The work counts are illustrative states for the mock-up, not database values.
PATIENTS = [
    # name, mrn, age, sex, to_review, conflicts, failed, summary
    ("Charlsie Volkman", "SYN-00006", 79, "Female", 19, 1, 1, "none"),
    ("Derrick Zachariah Klocko", "SYN-00007", 69, "Male", 0, 0, 0, "writing"),
    ("Dominique Kiehn", "SYN-00003", 49, "Female", 17, 1, 0, "none"),
    ("Jay Casper", "SYN-00004", 53, "Male", 6, 1, 0, "out_of_date"),
    ("Khalilah Sirena Feest", "SYN-00005", 57, "Female", 0, 2, 0, "ready"),
    ("Monte Adrian Medhurst", "SYN-00002", 49, "Male", 0, 0, 0, "ready"),
    ("William Vernetta Waters", "SYN-00001", 64, "Female", 14, 1, 0, "none"),
    ("Winston Ebert", "SYN-00008", 66, "Male", 3, 0, 0, "out_of_date"),
]

SUMMARY = {
    "ready": ("human", "circle-check", "Up to date"),
    "out_of_date": ("caution", "triangle-alert", "Out of date"),
    "writing": ("neutral", "loader", "Writing…"),
    "failed": ("caution", "triangle-alert", "Failed"),
    "none": ("plain", None, "None yet"),
}


def count(n, tone, glyph, unit, hidden=""):
    if n == 0:
        return '<span class="zero">0</span>'
    return f'<span class="status status--{tone}">{icon(glyph)}{n} {unit}{hidden}</span>'


def row(p):
    name, mrn, age, sex, review, conflicts, failed, summary = p
    tone, glyph, words = SUMMARY[summary]
    summary_cell = (f'<span class="status status--{tone}">{icon(glyph) if glyph else ""}{words}</span>'
                    if tone != "plain" else f'<span class="muted">{words}</span>')
    if failed:
        doc = "document" if failed == 1 else "documents"
        failed_cell = (f'<a class="work-link" href="#">{count(failed, "caution", "file-warning", "failed", f"<span class=visually-hidden> {doc} for {name}</span>")}</a>')
    else:
        failed_cell = count(0, "", "", "")
    return f"""        <tr>
          <th scope="row"><a class="row-link" href="#">{name}</a> <span class="muted">{age} y · {sex}</span></th>
          <td class="mono">{mrn}</td>
          <td class="num">{count(review, "ai", "circle-dashed", "to review")}</td>
          <td class="num">{count(conflicts, "caution", "triangle-alert", "open")}</td>
          <td class="num">{failed_cell}</td>
          <td>{summary_cell}</td>
        </tr>"""


CSS = """
.page { padding: var(--space-6); display: grid; gap: var(--space-4); }
.page-head { display: flex; align-items: flex-end; gap: var(--space-4); }
.page-head h1 { font-size: var(--text-24); }
.page-head p { color: var(--color-ink-muted); font-size: var(--text-16); }
.page-head .button { margin-left: auto; }
.worklist { --sticky-top: calc(var(--topbar-height)); }
.worklist th[scope="row"] { font-weight: var(--weight-regular); }
.worklist .row-link { font-weight: var(--weight-semibold); color: var(--color-ink); text-decoration: none; font-size: var(--text-14); }
.worklist .row-link:hover { text-decoration: underline; color: var(--color-accent); }
.worklist .muted { margin-left: var(--space-2); }
.worklist col.c-mrn { width: 150px; } .worklist col.c-n { width: 180px; } .worklist col.c-sum { width: 200px; }
.table-foot { display: flex; gap: var(--space-4); padding: var(--space-3) var(--space-4); border-top: 1px solid var(--color-border); color: var(--color-ink-muted); font-size: var(--text-14); }
.panel { overflow: clip; }
.panel thead th:first-child { border-top-left-radius: 0; }
"""

SCRIPT = """<script>
/* Demo only: the whole row opens the patient; the name link stays the one tab stop. */
document.querySelectorAll('.worklist tbody tr').forEach(function (tr) {
  tr.addEventListener('click', function (e) {
    if (e.target.closest('a')) return;
    tr.querySelector('.row-link').focus();
  });
});
</script>"""


def page():
    rows = "\n".join(row(p) for p in PATIENTS)
    review = sum(p[4] for p in PATIENTS)
    conflicts = sum(p[5] for p in PATIENTS)
    body = f"""    <div class="page">
      <div class="page-head">
        <div>
          <h1>My patients</h1>
          <p>Patients assigned to you. {review} facts to review and {conflicts} possible conflicts are open.</p>
        </div>
        <button class="button button--primary" type="button">{icon("user-plus")}Create patient</button>
      </div>
      <section class="panel" aria-labelledby="list-h">
        <h2 id="list-h" class="visually-hidden">Patients assigned to you</h2>
        <table class="dense worklist">
          <caption class="visually-hidden">Patients assigned to you</caption>
          <colgroup><col><col class="c-mrn"><col class="c-n"><col class="c-n"><col class="c-n"><col class="c-sum"></colgroup>
          <thead><tr>
            <th scope="col" aria-sort="ascending"><button class="sort" type="button">Patient {icon("arrow-down")}</button></th>
            <th scope="col"><button class="sort" type="button">MRN {icon("chevrons-up-down")}</button></th>
            <th scope="col" class="num"><button class="sort" type="button">Facts to review {icon("chevrons-up-down")}</button></th>
            <th scope="col" class="num"><button class="sort" type="button">Possible conflicts {icon("chevrons-up-down")}</button></th>
            <th scope="col" class="num"><button class="sort" type="button">Failed documents {icon("chevrons-up-down")}</button></th>
            <th scope="col"><button class="sort" type="button">Summary {icon("chevrons-up-down")}</button></th>
          </tr></thead>
          <tbody>
{rows}
          </tbody>
        </table>
        <p class="table-foot">8 patients, sorted by name.</p>
      </section>
      <p class="visually-hidden" role="status"></p>
    </div>"""
    return shell("My patients – CareLoop", body, CSS, SCRIPT)
