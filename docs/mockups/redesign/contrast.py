"""WCAG 2.1 contrast for every proposed token pair. Text pairs need 4.5, UI pairs 3.0."""
T = dict(
  ink="#17212E", ink_muted="#4A5768",
  page="#F4F6F8", surface="#FFFFFF", subtle="#EDF0F3", hover="#F3F6F9", selected="#E6EEF2",
  border="#D3D9E0", border_control="#7B8796",
  chrome="#142030", chrome_raised="#1F2E42", chrome_text="#C5CED9", chrome_text_strong="#FFFFFF", focus_on_chrome="#6CC6D4",
  accent="#0B6878", accent_hover="#08525F", on_accent="#FFFFFF",
  risk_text="#9A1C1C", risk_bg="#FCEBEA", risk_border="#C2453D", risk_strong="#B3261E",
  caution_text="#7A4400", caution_bg="#FFF2DA", caution_border="#BC7A12",
  human_text="#1A6A3B", human_bg="#E7F3EB", human_border="#4D9767",
  ai_text="#3A5480", ai_bg="#EBF0F7", ai_border="#6F87B1",
  neutral_text="#4A5768", neutral_bg="#EDF0F3", neutral_border="#848F9E",
  mark="#FFEA94", mark_selected="#FFD84A", paper="#FFFFFF", paper_ink="#22272E",
  disabled_text="#56616F", disabled_bg="#E4E8EC",
)
def lum(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def ratio(a,b):
    la,lb=sorted([lum(T[a]),lum(T[b])],reverse=True); return (la+0.05)/(lb+0.05)
TEXT=[("ink","page"),("ink","surface"),("ink","subtle"),("ink","hover"),("ink","selected"),
 ("ink_muted","page"),("ink_muted","surface"),("ink_muted","subtle"),("ink_muted","selected"),
 ("accent","surface"),("accent","page"),("accent","subtle"),("accent","selected"),("on_accent","accent"),("on_accent","accent_hover"),
 ("chrome_text","chrome"),("chrome_text_strong","chrome"),("chrome_text_strong","chrome_raised"),("chrome_text","chrome_raised"),
 ("risk_text","risk_bg"),("risk_text","surface"),("caution_text","caution_bg"),("caution_text","surface"),
 ("human_text","human_bg"),("human_text","surface"),("ai_text","ai_bg"),("ai_text","surface"),
 ("neutral_text","neutral_bg"),("neutral_text","surface"),
 ("paper_ink","paper"),("paper_ink","mark"),("paper_ink","mark_selected"),("disabled_text","disabled_bg"),
 ("ink","risk_bg"),("ink_muted","risk_bg"),("accent","risk_bg"),("ai_text","selected"),("ink_muted","ai_bg")]
UI=[("border_control","surface"),("border_control","page"),("accent","surface"),("accent","page"),("accent","selected"),("focus_on_chrome","chrome"),("focus_on_chrome","chrome_raised"),
 ("risk_border","surface"),("risk_strong","risk_bg"),("risk_strong","surface"),("caution_border","surface"),("human_border","surface"),("ai_border","surface"),("neutral_border","surface"),
 ("paper_ink","mark_selected"),("chrome_text","chrome"),("risk_border","risk_bg")]
bad=0
print("| Foreground | Background | Ratio | Need |\n|---|---|---|---|")
for kind,pairs,need in (("text",TEXT,4.5),("ui",UI,3.0)):
    for a,b in pairs:
        r=ratio(a,b); ok=r>=need; bad+=not ok
        print(f"| `{a}` {T[a]} | `{b}` {T[b]} | {r:.2f}:1{'' if ok else ' FAIL'} | {need} {kind} |")
print("\nfailures:",bad)
