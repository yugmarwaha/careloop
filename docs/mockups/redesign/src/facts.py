from html import escape

from build import icon, shell

FILE = "discharge_summary.jpg"
# The page text of data/documents/SYN-00003/discharge_summary.jpg as the transcription gives it.
PAGE = """Riverbend Community Hospital
100 Example Way, Example City | Tel 555-0100

Discharge Summary
Patient: Dominique Kiehn
Date of birth: 1977-07-08
Sex: Female
MRN: SYN-00003
Discharge date: 2026-09-04

Hospital course
Admitted for evaluation and medication review.
Condition at discharge: stable.

Discharge diagnoses
Localized, primary osteoarthritis of the hand
Essential hypertension
Sepsis
Septic shock
Traumatic or nontraumatic brain injury

Allergies
Mold
Penicillin V

Discharge medications
amlodipine 2.5 mg tablet, take by mouth once daily
fexofenadine 60 mg tablet, take by mouth as needed
hydrochlorothiazide 25 mg tablet, take by mouth once daily
lisinopril 10 mg tablet, take by mouth once daily
naproxen 220 mg tablet, take by mouth once daily

Follow-up
See your primary care clinician within two weeks.

Signed: R. Okafor, MD

Synthetic record made for CareLoop testing. Not a real patient.
Page 1 of 1"""

VERIFIED = ("human", "circle-check", "Verified")
AI = ("ai", "circle-dashed", "AI-suggested")
UNVERIFIED = ("caution", "triangle-alert", "Unverified")
NAIR = "P. Nair · 2 Dec 2026"

# kind group, (name, dose, rest, quote, status, decided)
GROUPS = [
    ("Diagnoses", [
        ("Localized, primary osteoarthritis of the hand", None, None, "Localized, primary osteoarthritis of the hand", VERIFIED, NAIR),
        ("Essential hypertension", None, None, "Essential hypertension", VERIFIED, NAIR),
        ("Sepsis", None, None, "Sepsis", AI, None),
        ("Septic shock", None, None, "Septic shock", AI, None),
        ("Traumatic or nontraumatic brain injury", None, None, "Traumatic or nontraumatic brain injury", AI, None),
    ]),
    ("Allergies", [
        ("Mold", None, "reaction not stated", "Mold", AI, None),
        ("Penicillin V", None, "reaction not stated", "Penicillin V", AI, None),
    ]),
    ("Medications", [
        ("amlodipine", "2.5 mg", "oral, once daily", "amlodipine 2.5 mg tablet, take by mouth once daily", VERIFIED, "P. Nair · 2 Dec 2026"),
        ("fexofenadine", "60 mg", "oral, as needed", "fexofenadine 60 mg tablet, take by mouth as needed", AI, None),
        ("hydrochlorothiazide", "25 mg", "oral, once daily", "hydrochlorothiazide 25 mg tablet, take by mouth once daily", AI, None),
        ("lisinopril", "10 mg", "oral, once daily", "lisinopril 10 mg tablet, take by mouth once daily", UNVERIFIED, None),
        ("naproxen", "220 mg", "oral, once daily", "naproxen 220 mg tablet, take by mouth once daily", AI, None),
    ]),
]
SELECTED = "Penicillin V"


def marked_page():
    quotes = [f[3] for _, facts in GROUPS for f in facts]
    out = []
    for line in PAGE.split("\n"):
        hit = next((q for q in quotes if line == q or line.startswith(q + " ") or line == q), None)
        hit = hit if hit and line.startswith(hit) else None
        if hit:
            rest = escape(line[len(hit):])
            if hit == SELECTED:
                out.append(f'<mark class="evidence evidence--selected" aria-current="true" tabindex="-1" id="quote">{escape(hit)}</mark>{rest}')
            else:
                out.append(f'<mark class="evidence">{escape(hit)}</mark>{rest}')
        else:
            out.append(escape(line))
    return "\n".join(out)


def value(name, dose, rest):
    v = f'<span class="fact-name">{escape(name)}</span>'
    if dose:
        v = f'<span class="drug-dose">{v} <b class="dose">{dose}</b></span>'
    if rest:
        v += f'<span class="fact-rest">, {escape(rest)}</span>' if dose else f' <span class="fact-rest">({escape(rest)})</span>'
    return v


def status(s):
    tone, glyph, words = s
    return f'<span class="status status--{tone}">{icon(glyph)}{words}</span>'


DETAIL = f"""          <tr class="detail" id="detail-penicillin">
            <td colspan="4">
              <div class="detail__grid">
                <div class="detail__value">
                  <p class="detail__kind">Allergy</p>
                  <p class="detail__big">Penicillin V</p>
                  <p class="muted">Reaction not stated in this document.</p>
                </div>
                <figure class="quote">
                  <blockquote>Penicillin V</blockquote>
                  <figcaption><button class="chip" type="button" aria-label="Source: {FILE}, page 1">{icon("file-text")}p.1</button> {FILE}, under “Allergies”</figcaption>
                </figure>
              </div>
              <div class="alert alert--risk" role="note" aria-labelledby="alert-h">
                {icon("octagon-alert", "icon icon--20")}
                <div>
                  <p class="alert__title" id="alert-h">Danger: allergy and medication <span class="muted rule">C2</span></p>
                  <p class="alert__text">The prescription of 8 Oct 2026 orders <b>amoxicillin <span class="dose">500 mg</span></b>, oral, three times daily, and amoxicillin is a penicillin. Confirm the allergy and its reaction with the patient before the prescription is used. A penicillin given to an allergic patient can cause anaphylaxis.</p>
                  <p class="alert__links"><a href="#">Decide on Possible conflicts</a><a href="#">Open prescription.pdf, page 1</a></p>
                </div>
              </div>
              <p class="provenance">{icon("circle-dashed")}AI-suggested from {FILE} on 2 Dec 2026, 8:47 AM. No clinician has reviewed it.</p>
              <div class="actionbar">
                <button class="button button--primary" type="button" aria-label="Approve Penicillin V (reaction not stated)">{icon("circle-check")}Approve</button>
                <button class="button" type="button" aria-label="Correct Penicillin V (reaction not stated)">{icon("pencil")}Correct</button>
                <button class="button" type="button" aria-label="Reject Penicillin V (reaction not stated)">{icon("x")}Reject</button>
                <span class="actionbar__spacer"></span>
                <span class="muted">Fact 7 of 12</span>
                <button class="button button--quiet" type="button">{icon("chevron-left")}Previous</button>
                <button class="button button--quiet" type="button">Next{icon("chevron-right")}</button>
              </div>
            </td>
          </tr>"""


def rows():
    out = []
    n = 0
    for group, facts in GROUPS:
        out.append(f'          <tr class="group"><th colspan="4" scope="colgroup">{group} <span class="muted">{len(facts)}</span></th></tr>')
        for name, dose, rest, quote, st, decided in facts:
            n += 1
            sel = name == SELECTED
            conflict = (f' <span class="status status--risk inline-flag">{icon("octagon-alert")}Allergy conflict</span>' if sel else "")
            decided_cell = escape(decided) if decided else '<span class="muted">–</span>'
            label = f"{name} {dose or ''} {rest or ''}".replace("  ", " ").strip()
            out.append(f"""          <tr class="{'is-selected' if sel else ''}" {'aria-selected="true"' if sel else ''}>
            <td>{status(st)}</td>
            <th scope="row"><button class="fact-select" type="button" aria-pressed="{'true' if sel else 'false'}"{' aria-expanded="true" aria-controls="detail-penicillin"' if sel else ''}>{value(name, dose, rest)}</button>{conflict}</th>
            <td class="decided">{decided_cell}</td>
            <td class="num"><button class="chip" type="button" aria-label="Source: {FILE}, page 1, for {escape(label)}">{icon("file-text")}p.1</button></td>
          </tr>""")
            if sel:
                out.append(DETAIL)
    return "\n".join(out)


CSS = """
:root { --banner-offset: 240px; }
.work { display: grid; grid-template-columns: minmax(420px, 5fr) minmax(0, 7fr); gap: var(--space-4); padding: var(--space-4) var(--space-6) var(--space-8); align-items: start; }
.source { position: sticky; top: calc(var(--banner-offset) + var(--space-4)); max-height: calc(100vh - var(--banner-offset) - var(--space-8)); display: flex; flex-direction: column; }
.source__tools { display: flex; gap: var(--space-3); align-items: center; padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--color-border); flex-wrap: wrap; }
.source__tools label { font-size: var(--text-14); color: var(--color-ink-muted); }
.select { font: inherit; font-size: var(--text-14); height: 32px; border: 1px solid var(--color-border-control); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-ink); padding: 0 var(--space-2); }
.source__tools .grow { flex: 1; }
.source__title { display: flex; align-items: baseline; gap: var(--space-3); padding: var(--space-3) var(--space-4) 0; }
.source__title h2 { font-size: var(--text-16); }
.source__meta { padding: 0 var(--space-4); font-size: var(--text-14); color: var(--color-ink-muted); line-height: var(--leading-tight); }
.source__title a { margin-left: auto; white-space: nowrap; font-size: var(--text-14); display: inline-flex; gap: var(--space-1); align-items: center; }
.transcribed { margin: var(--space-2) var(--space-4) 0; display: flex; gap: var(--space-2); align-items: flex-start; font-size: var(--text-14); line-height: var(--leading-tight); color: var(--color-ink-muted); }
.desk { position: relative; background: var(--color-surface-subtle); margin: var(--space-3) var(--space-4) var(--space-3); border-radius: var(--radius-sm); padding: var(--space-3); overflow: auto; min-height: 0; flex: 1; border: 1px solid var(--color-border); }
.paper { background: var(--color-paper); color: var(--color-paper-ink); font-family: var(--font-sans); font-size: var(--text-16); line-height: var(--leading-prose); padding: var(--space-5) var(--space-6); white-space: pre-wrap; max-width: var(--measure); border: 1px solid var(--color-border); margin: 0 auto; }
.paper:focus-visible { outline-offset: -3px; }
/* Every quoted passage is marked, but only the selected fact's quote is filled, so the eye lands on one place. */
mark.evidence { background: none; color: inherit; padding: 0; border-bottom: 2px dotted var(--color-ink-muted); }
mark.evidence--selected { background: var(--color-mark-selected); border-bottom-color: transparent; padding: 1px 2px; border-radius: 2px; outline: 2px solid var(--color-paper-ink); outline-offset: 1px; }
.source__foot { display: flex; gap: var(--space-2); align-items: center; padding: 0 var(--space-4) var(--space-3); font-size: var(--text-14); }
.source__foot .muted { margin-left: auto; }
.button--icon { width: 32px; padding: 0; justify-content: center; }

.facts { --sticky-top: var(--banner-offset); }
.facts .panel__head .muted { font-size: var(--text-14); }
.facts .panel__head .tally { margin-left: auto; display: flex; gap: var(--space-2); }
.facts col.c-status { width: 148px; } .facts col.c-decided { width: 156px; } .facts col.c-src { width: 76px; }
.facts tbody th { font-weight: var(--weight-regular); white-space: normal; }
.facts tr.group th { height: 32px; background: var(--color-surface); color: var(--color-ink); font-weight: var(--weight-semibold); font-size: var(--text-14); cursor: default; }
.facts tr.group:hover { background: none; }
.facts tr.group .muted { font-weight: var(--weight-regular); margin-left: var(--space-1); }
.fact-select { font: inherit; color: var(--color-ink); background: none; border: 0; padding: 0; text-align: left; cursor: pointer; }
.fact-select:hover .fact-name { text-decoration: underline; }
.fact-name { font-weight: var(--weight-medium); }
.drug-dose { white-space: nowrap; }
.dose { font-weight: var(--weight-semibold); white-space: nowrap; }
.fact-rest { color: var(--color-ink); }
.decided { color: var(--color-ink-muted); }
.inline-flag { margin-left: var(--space-2); }
tr.is-selected, tr.is-selected:hover { background: var(--color-row-selected); box-shadow: inset 3px 0 0 var(--color-accent); }
tr.is-selected > * { border-bottom-color: transparent; }
.chip { font: inherit; font-size: var(--text-14); line-height: 1; display: inline-flex; align-items: center; gap: var(--space-1); height: 24px; padding: 0 6px; border: 1px solid var(--color-border-control); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-ink); cursor: pointer; }
.chip:hover { border-color: var(--color-accent); color: var(--color-accent); }
.chip .icon { width: 14px; height: 14px; }

tr.detail { cursor: default; background: var(--color-row-selected); box-shadow: inset 3px 0 0 var(--color-accent); }
tr.detail:hover { background: var(--color-row-selected); }
tr.detail > td { white-space: normal; height: auto; padding: var(--space-2) var(--space-4) var(--space-4) var(--space-6); border-bottom: 1px solid var(--color-border-control); }
.detail__grid { display: grid; grid-template-columns: 220px 1fr; gap: var(--space-4); align-items: start; }
.detail__kind { font-size: var(--text-14); color: var(--color-ink-muted); }
.detail__big { font-size: var(--text-20); font-weight: var(--weight-semibold); line-height: var(--leading-tight); }
.detail__value .muted { font-size: var(--text-14); }
.quote { margin: 0; background: var(--color-surface); border: 1px solid var(--color-border); border-left: 3px solid var(--color-mark-selected); border-radius: var(--radius-sm); padding: var(--space-2) var(--space-3); }
.quote blockquote { margin: 0; font-family: var(--font-sans); font-size: var(--text-16); line-height: var(--leading-prose); }
.quote blockquote::before { content: "“"; } .quote blockquote::after { content: "”"; }
.quote figcaption { font-size: var(--text-14); color: var(--color-ink-muted); display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-1); }
.alert { display: flex; gap: var(--space-3); margin-top: var(--space-3); padding: var(--space-3) var(--space-4); border-radius: var(--radius-sm); border: 1px solid; }
.alert--risk { background: var(--color-risk-bg); border-color: var(--color-risk-border); box-shadow: inset 4px 0 0 var(--color-risk-strong); color: var(--color-risk-text); }
.alert .icon { margin-top: 2px; }
.alert__title { font-weight: var(--weight-semibold); line-height: var(--leading-tight); }
.alert__title .rule { font-weight: var(--weight-regular); margin-left: var(--space-1); }
.alert__text { color: var(--color-ink); margin-top: var(--space-1); max-width: var(--measure); font-size: var(--text-16); line-height: var(--leading-prose); }
.alert__links { display: flex; gap: var(--space-4); margin-top: var(--space-2); font-size: var(--text-14); }
.provenance { display: flex; gap: var(--space-2); align-items: center; margin-top: var(--space-3); font-size: var(--text-14); color: var(--color-ai-text); }
.actionbar { display: flex; gap: var(--space-2); align-items: center; margin-top: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--color-border); font-size: var(--text-14); }
.actionbar__spacer { flex: 1; }
.footnote { font-size: var(--text-14); color: var(--color-ink-muted); padding: var(--space-3) var(--space-4); border-top: 1px solid var(--color-border); }
.search { margin-top: var(--space-4); }
.search form { display: flex; gap: var(--space-2); padding: var(--space-3) var(--space-4) var(--space-4); align-items: flex-end; }
.search .field { flex: 1; display: grid; gap: var(--space-1); }
.search label { font-size: var(--text-14); font-weight: var(--weight-medium); }
.search .hint { font-size: var(--text-14); color: var(--color-ink-muted); }
.input { font: inherit; font-size: var(--text-16); height: 36px; border: 1px solid var(--color-border-control); border-radius: var(--radius-sm); padding: 0 var(--space-3); color: var(--color-ink); background: var(--color-surface); }
.search .button { height: 36px; }
"""

SCRIPT = """<script>
/* The banner is sticky; panels below stick under its measured bottom edge. */
var banner = document.querySelector('.banner');
function setOffset() { document.documentElement.style.setProperty('--banner-offset', banner.getBoundingClientRect().bottom + 'px'); }
new ResizeObserver(setOffset).observe(banner); setOffset();
/* The source opens at the selected fact's quote, scrolling inside its own box only. */
var desk = document.querySelector('.desk'), q = document.getElementById('quote');
desk.scrollTop = q.offsetTop - desk.clientHeight / 3;
/* Demo only: hover and focus show the whole row as the target; the name button is the tab stop. */
document.querySelectorAll('.facts tbody tr:not(.group):not(.detail)').forEach(function (tr) {
  tr.addEventListener('click', function (e) { if (!e.target.closest('button')) tr.querySelector('.fact-select').focus(); });
});
</script>"""


def page():
    body = f"""    <section class="banner" aria-label="Patient">
      <div class="banner__identity">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="#">Patients</a> / Dominique Kiehn</nav>
        <h1 class="banner__name">Dominique Kiehn</h1>
        <dl class="banner__facts">
          <div><dt>Born</dt><dd>8 Jul 1977 (49 y)</dd></div>
          <div><dt>Sex</dt><dd>Female</dd></div>
          <div><dt>MRN</dt><dd class="mono patient-header__mrn">SYN-00003</dd></div>
        </dl>
        <dl class="banner__work" aria-label="Waiting on this patient">
          <dt class="visually-hidden">Facts to review</dt><dd style="margin:0"><span class="status status--ai">{icon("circle-dashed")}17 to review</span></dd>
          <dt class="visually-hidden">Possible conflicts</dt><dd style="margin:0"><a class="work-link" href="#"><span class="status status--caution">{icon("triangle-alert")}1 open conflict</span></a></dd>
          <dt class="visually-hidden">Summary</dt><dd style="margin:0"><a class="work-link" href="#"><span class="status status--neutral">Summary: none yet</span></a></dd>
        </dl>
      </div>
      <div class="allergy-band">
        <span class="allergy-band__label">{icon("octagon-alert", "icon icon--20")}Allergies</span>
        <span class="allergy-band__items">Penicillin V<span class="sep" aria-hidden="true">|</span>Mold</span>
        <span class="allergy-band__meta">Reactions not stated. AI-suggested from {FILE}, 4 Sep 2026; not yet verified.</span>
        <a href="#">Review allergies</a>
      </div>
      <nav class="tabs" aria-label="Patient record">
        <a class="tab" href="#">Documents</a>
        <a class="tab" href="#" aria-current="page">Facts <span class="status status--ai">{icon("circle-dashed")}17<span class="visually-hidden"> to review</span></span></a>
        <a class="tab" href="#">Possible conflicts <span class="status status--caution">{icon("triangle-alert")}1<span class="visually-hidden"> open</span></span></a>
        <a class="tab" href="#">Timeline</a>
        <a class="tab" href="#">Summary</a>
      </nav>
      <p class="visually-hidden" role="status"></p>
    </section>

    <div class="work">
      <section class="panel source" aria-labelledby="src-h">
        <div class="source__tools">
          <label for="doc">Document</label>
          <select class="select grow" id="doc"><option>{FILE} (9 waiting for review)</option><option>prescription.pdf (3 waiting for review)</option><option>lab_report.pdf (5 waiting for review)</option></select>
        </div>
        <div class="source__title">
          <h2 id="src-h">{FILE} · page 1</h2>
          <a href="#">Open the original, page 1{icon("external-link")}</a>
        </div>
        <p class="source__meta">Discharge summary, 4 Sep 2026. Riverbend Community Hospital.</p>
        <p class="transcribed">{icon("scan-text")}The AI transcribed this text from an image. Open the original to compare.</p>
        <div class="desk">
          <div class="paper" role="region" tabindex="0" aria-label="Text of {FILE}, page 1">{marked_page()}</div>
        </div>
        <div class="source__foot">
          <button class="button" type="button">Jump to quote</button>
          <span class="muted">Page 1 of 1</span>
          <button class="button button--icon" type="button" aria-label="Previous page" disabled>{icon("chevron-left")}</button>
          <button class="button button--icon" type="button" aria-label="Next page" disabled>{icon("chevron-right")}</button>
        </div>
      </section>

      <div>
        <section class="panel facts" aria-labelledby="facts-h">
          <div class="panel__head">
            <h2 id="facts-h">Extracted facts (12)</h2>
            <span class="muted">from {FILE}</span>
            <span class="tally"><span class="status status--ai">{icon("circle-dashed")}9 to review</span><span class="status status--human">{icon("circle-check")}3 verified</span></span>
          </div>
          <table class="dense">
            <caption class="visually-hidden">Facts extracted from {FILE}, grouped by kind</caption>
            <colgroup><col class="c-status"><col><col class="c-decided"><col class="c-src"></colgroup>
            <thead><tr><th scope="col">Status</th><th scope="col">Fact</th><th scope="col">Decided by</th><th scope="col" class="num">Source</th></tr></thead>
            <tbody>
{rows()}
            </tbody>
          </table>
          <p class="footnote">Only verified or corrected facts are used in the summary.</p>
        </section>

        <section class="panel search" aria-labelledby="search-h">
          <div class="panel__head"><h2 id="search-h">Evidence search</h2><span class="muted">Finds passages in this patient’s documents. It decides nothing.</span></div>
          <form role="search">
            <div class="field">
              <label for="q">Search this patient’s documents</label>
              <input class="input" id="q" type="search" maxlength="500">
              <span class="hint">For example: potassium, or stopped lisinopril.</span>
            </div>
            <button class="button" type="submit" disabled>{icon("search")}Search</button>
          </form>
        </section>
      </div>
    </div>"""
    return shell("Facts – Dominique Kiehn – CareLoop", body, CSS, SCRIPT)
