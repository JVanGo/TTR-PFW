# Small-category rule for club tournaments — alternatives

The live rule (since 2026-11-02) judges a club-tournament category by **FLTT classes**: if fewer than 6 players of the category's higher class entered, placers of that class get 8/4/2 instead of 12/8/4 DTR points (`lib/import/tournament-entries.ts`).

Two alternatives that use DTR values instead of FLTT classes are built in as opt-in switches. Neither is live. Both can be compared with the live rule, read-only, with `scripts/compare-small-category-rule.ts`.

| Switch                              | Status                                              | Code                                                         |
| ----------------------------------- | --------------------------------------------------- | ------------------------------------------------------------ |
| `SMALL_CATEGORY_RULE=dtr-band`      | Built and compared for 25/26 and 26/27 (2026-12-20) | `decideByDtrBand` in `lib/import/small-category-dtr.ts`      |
| `SMALL_CATEGORY_RULE=rating-window` | Parked for later (2026-12-20)                       | `decideByRatingWindow` in `lib/import/small-category-dtr.ts` |

**Limitation of both in the simulation:** the tournament PDFs list only the placers, so who entered a category is rebuilt from that day's tournament games. Adults are assigned by the FLTT classes a category is open to (within ±2 of the PDF's participant count for 89% of categories). Youth categories use the players the placer's games link them to, and that group is trusted only if its size matches the PDF's participant count within 1. In a real DTR system the federation would have the full entry lists, so the texts below don't mention any of this.

---

## Version 1: DTR bands (`dtr-band`)

Text for the "Vereinsturniere" section of the DëschtennisRating document:

> **Schwach besetzte Kategorien**
>
> Damit eine Platzierung in einer schwach besetzten Kategorie nicht gleich viel zählt wie in einer gut besetzten, gilt: Jede Kategorie umfasst zwei DTR-Bereiche, einen oberen und einen unteren. Treten weniger als 6 Spieler aus dem oberen DTR-Bereich an, erhalten die Spieler aus diesem Bereich für ihre Platzierung nur 8, 4 beziehungsweise 2 DTR-Punkte anstatt 12, 8 beziehungsweise 4 DTR-Punkte.
>
> Maßgeblich ist dabei der DTR-Wert eines Spielers unmittelbar vor Beginn des Turniers. Das gilt sowohl für den platzierten Spieler als auch für die Teilnehmer, die gezählt werden:
>
> - Zum oberen DTR-Bereich zählen alle Teilnehmer, deren DTR-Wert vor dem Turnier die untere Grenze dieses Bereichs erreicht oder übersteigt. In einer Kategorie für DTR-Werte von 1300 bis 1499 sind das zum Beispiel alle Teilnehmer mit einem DTR-Wert ab 1400.
> - Ein platzierter Spieler, dessen DTR-Wert vor dem Turnier im unteren DTR-Bereich der Kategorie liegt, erhält immer die vollen DTR-Punkte.
> - Ob 0 oder 5 Spieler aus dem oberen DTR-Bereich antreten, macht keinen Unterschied: Die Kürzung ist in beiden Fällen dieselbe.
> - Die höchsten Kategorien umfassen mehrere obere DTR-Bereiche (1800 bis 1999, 2000 bis 2349 und ab 2350). Dort wird jeder dieser Bereiche einzeln betrachtet: Ein platzierter Spieler wird an der Anzahl der Teilnehmer aus seinem eigenen DTR-Bereich gemessen.
> - In Kategorien mit nur einem DTR-Bereich (zum Beispiel bis 999) zählen alle Teilnehmer der Kategorie.
> - Bei Jugendturnieren gilt dieselbe Regel. Als oberer DTR-Bereich gilt der stärkste DTR-Bereich, der für die Kategorie vorgesehen ist.
>
> _Beispiel:_ In einer Kategorie für DTR-Werte von 1600 bis 1799 treten 21 Spieler an. Vor dem Turnier haben 4 von ihnen einen DTR-Wert ab 1700. Der Sieger mit einem DTR-Wert von 1745 erhält deshalb 8 statt 12 DTR-Punkte. Ein Finalist mit einem DTR-Wert von 1680 erhält dagegen die vollen 8 DTR-Punkte.

Comparison with the live rule (2026-12-20, with the youth fix):

|                                            | 25/26 | 26/27 |
| ------------------------------------------ | ----- | ----- |
| Placements judged by both rules            | 1,438 | 596   |
| Full becomes reduced                       | 142   | 45    |
| Reduced becomes full                       | 29    | 6     |
| Bonus points handed out, net               | −376  | −118  |
| Players with a different end-of-season DTR | 264   | 88    |

---

## Version 2: rating window (`rating-window`) — parked

Each placer is judged individually, with no bands at all: the placer is compared with how many equal or stronger players entered their category.

Text for the "Vereinsturniere" section of the DëschtennisRating document:

> **Schwach besetzte Kategorien**
>
> Damit eine Platzierung in einer schwach besetzten Kategorie nicht gleich viel zählt wie in einer gut besetzten, wird für jeden platzierten Spieler geprüft, wie viele ebenbürtige oder stärkere Gegner in seiner Kategorie angetreten sind.
>
> Als ebenbürtig oder stärker gilt jeder Teilnehmer der Kategorie, dessen DTR-Wert höchstens 100 Punkte unter dem DTR-Wert des platzierten Spielers liegt oder höher ist. Der platzierte Spieler selbst wird mitgezählt. Maßgeblich sind die DTR-Werte aller Spieler unmittelbar vor Beginn des Turniers.
>
> Sind es weniger als 6 solcher Teilnehmer, erhält der Spieler für seine Platzierung nur 8, 4 beziehungsweise 2 DTR-Punkte anstatt 12, 8 beziehungsweise 4 DTR-Punkte.
>
> - Ob 0 oder 5 ebenbürtige oder stärkere Teilnehmer antreten, macht keinen Unterschied: Die Kürzung ist in beiden Fällen dieselbe.
> - Die Prüfung erfolgt für jeden platzierten Spieler einzeln. In derselben Kategorie kann ein Spieler die vollen und ein anderer die gekürzten DTR-Punkte erhalten.
> - Bei Jugendturnieren gilt dieselbe Regel. Gezählt werden nur die Teilnehmer der jeweiligen Kategorie.
>
> _Beispiel:_ In einer Kategorie treten 21 Spieler an. Der Sieger hat vor dem Turnier einen DTR-Wert von 1745. Neben ihm haben nur 3 weitere Teilnehmer einen DTR-Wert von 1645 oder mehr. Mit dem Sieger selbst sind das 4 Spieler, also weniger als 6. Er erhält deshalb 8 statt 12 DTR-Punkte. Der Finalist hat einen DTR-Wert von 1610. Für ihn zählen alle Teilnehmer ab 1510, und davon gibt es 9. Er erhält deshalb die vollen 8 DTR-Punkte.

Comparison with the live rule (2026-12-20, margin 100):

|                                            | 25/26                        | 26/27 |
| ------------------------------------------ | ---------------------------- | ----- |
| Placements judged by both rules            | 1,636                        | 661   |
| Full becomes reduced                       | 103                          | 35    |
| Reduced becomes full                       | 35                           | 16    |
| Bonus points handed out, net               | −246                         | −72   |
| Players with a different end-of-season DTR | 207                          | 81    |
| Biggest difference                         | SCHEUER Jérôme −33 (A2 → A3) | −8    |

What drives it: a player far above their field loses out (SCHEUER Jérôme, DTR 1941–1996, had only 1–5 entrants within 100 points in most A3-B1 / A-B1 categories, so 15 of his 17 placements in 25/26 are reduced). D3 placers with a DTR above 1000 among much weaker players are reduced too (26 in 25/26), which the live rule never does since it counts every D3 entrant. Weaker placers in a strong field get the full bonus instead (20 in C1-C2 in 25/26). 35 youth placements in 25/26 kept the live decision because their draw couldn't be rebuilt (Kordall 2026-03-28, Diddeleng 2026-05-30).

Open questions for later:

- **The margin** (`RATING_WINDOW`, now 100). 100–150 was suggested. A larger margin counts more players as equal, so fewer placements are reduced.
- **Counting the placer.** The placer counts toward the 6, as in the live rule. Counting only opponents would need a threshold of 5 for the same result.
- **Entrants with no DTR at all** (a handful of unresolved names) stand in with the middle of their FLTT class's DTR band (`ratingForClass`).
- Unlike `dtr-band`, this rule also judges single-class categories such as D3, since it looks only at ratings.
