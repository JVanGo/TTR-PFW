# Handicap head starts: FLTT table vs. real Coupe Felten results

Worked out on 2026-12-21. This is a proposal to keep in mind; nothing in the code uses it.

## The FLTT handicap system today

Source: Annuaire FLTT 2026-2027, section "XQ. Handicap-Spielsystem", page 213
(https://www.fltt.lu/media/7c22b6e9-446f-4857-988a-837b5e7fab12/annuaire-fltt-2026-2027.pdf).

- Of the official FLTT competitions, only the **Coupe Félix FELTEN** is played with handicap.
- In each set, the higher-classed player gives the lower-classed player a head start. The size depends on both
  players' current Klassement and comes from the table below. Sets are played to 11 points.
- In the deciding set, the players change ends once the player who is catching up on the head start reaches 5 points.
- FLTT Reglemente (version 2025-09-16, https://www.fltt.lu/media/c6b299f6-1745-4555-92c3-3431fea8ab90/fltt-reglemente-v-2025-09-16.pdf):
  - Art. 5.3.207, page 110: only players with a **DTR below 1800 on 1 August** who are **at least 16** on the match
    day may play in the Coupe Felten. (The FLTT text says "classed B1 or lower"; B1 is the DTR band 1700–1799.)
    Every singles game is played with handicap, using the Klassement valid on the match day.
  - Art. 5.2.407, page 99: handicap tournaments may set their own handicap table in their tournament rules.
    Otherwise the annuaire table applies.
- There is no French version of these rules, and no 33-point format: the Coupe Felten results are all set scores
  (3:0 to 3:2, best of 5 sets to 11).

FLTT handicap table (points the stronger player gives):

| weaker ↓ / stronger → | A1  | A2  | A3  | B1  | B2  | B3  | C1  | C2  | C3  | D1  | D2  |
| --------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A2**                | 1   |     |     |     |     |     |     |     |     |     |     |
| **A3**                | 2   | 2   |     |     |     |     |     |     |     |     |     |
| **B1**                | 2   | 2   | 2   |     |     |     |     |     |     |     |     |
| **B2**                | 3   | 3   | 3   | 2   |     |     |     |     |     |     |     |
| **B3**                | 4   | 4   | 4   | 3   | 2   |     |     |     |     |     |     |
| **C1**                | 5   | 5   | 5   | 4   | 3   | 2   |     |     |     |     |     |
| **C2**                | 6   | 6   | 6   | 5   | 4   | 3   | 2   |     |     |     |     |
| **C3**                | 7   | 7   | 7   | 6   | 5   | 4   | 3   | 2   |     |     |     |
| **D1**                | 8   | 8   | 8   | 7   | 6   | 5   | 4   | 3   | 2   |     |     |
| **D2**                | 9   | 9   | 9   | 8   | 7   | 6   | 5   | 4   | 3   | 2   |     |
| **D3**                | 9   | 9   | 9   | 9   | 8   | 7   | 6   | 5   | 4   | 3   | 2   |

## The data

- All "COU FELTEN" games (Q, QL, TF rounds) from the saved FLTT player histories (`TTR/r2-cache`).
- Each game appears in both players' histories, so duplicates were removed. Forfeits were skipped.
- That leaves **5,413 games from 2019-20 to 26-27** (until 2026-12-13). Each record has the date, both players'
  FLTT class and the set score. The points within a set are not stored.
- For the games since 25/26, both players' DTR before the game day was looked up in the live season results.
  This worked for **1,640 games**; the rest had no unique name match.

## Result 1: the FLTT head starts are too small

How often the stronger player (by FLTT class) won with the head start. A fair head start would give 50%.

| Class gap | Games | Stronger player won |
| --------- | ----- | ------------------- |
| 1         | 1,635 | 55%                 |
| 2         | 1,145 | 63%                 |
| 3         | 816   | 74%                 |
| 4         | 511   | 74%                 |
| 5         | 241   | 81%                 |
| 6         | 116   | 79%                 |
| 7+        | 37    | 76%                 |

By season (class gap 1 / 2 / 3 / 4+):

| Season | 1   | 2   | 3   | 4+  |
| ------ | --- | --- | --- | --- |
| 20-21  | 52% | 70% | 84% | 84% |
| 21-22  | 58% | 61% | 79% | 82% |
| 22-23  | 55% | 65% | 81% | 84% |
| 23-24  | 56% | 68% | 72% | 78% |
| 24-25  | 59% | 65% | 72% | 75% |
| 25-26  | 52% | 63% | 76% | 67% |
| 26-27  | 51% | 53% | 61% | 74% |

The stronger player came out ahead in every season. 26/27 is the closest to fair so far.

## Result 2: a calculation from DTR alone was wrong for big gaps

A first attempt calculated the head starts from DTR alone, without real results. It turned DTR win chances into
point win chances and assumed every point is independent. Compared with the real games since 25/26, by DTR gap
(stronger player's win rate with the current head starts):

| DTR gap | Games | Real result | Calculated |
| ------- | ----- | ----------- | ---------- |
| 0–100   | 551   | 53%         | 49%        |
| 100–200 | 379   | 58%         | 55%        |
| 200–300 | 282   | 65%         | 61%        |
| 300–400 | 217   | 68%         | 58%        |
| 400–600 | 186   | 76%         | 45%        |
| 600+    | 25    | 88%         | 19%        |

Up to a 300 DTR gap the calculation is close. Above that, strong players win far more often than it predicts.
It suggested smaller head starts for big gaps, but the real results call for bigger ones, so that calculation
is no longer the main proposal. Its tables are kept below as an alternative.

## The proposal: a head start from the real results

A logistic regression on the 1,640 games with DTR, with the DTR gap and the head start as inputs, gives:

- each 100 DTR of gap raises the stronger player's odds by about as much as **1.8 points of head start** lowers them;
- so **one point of head start is worth about 55 DTR**, fairly evenly across the whole range.

### By DTR difference (recommended)

| DTR difference | Head start  |
| -------------- | ----------- |
| under 30       | 0           |
| 30–79          | 1           |
| 80–139         | 2           |
| 140–189        | 3           |
| 190–249        | 4           |
| 250–299        | 5           |
| 300–349        | 6           |
| 350–409        | 7           |
| 410–464        | 8           |
| 465 and more   | 9 (maximum) |

The maximum stays at 9, as in the FLTT table. The results would call for more on big gaps, but a head start of
10 or more is hardly playable in a set to 11. So above about 470 DTR the stronger player stays the favourite.

### By band (if the head start has to stay class-based)

This uses the median DTR of the active players in each band on 2026-12-21: A1 2527, A2 2119, A3 1864, B1 1741,
B2 1645, B3 1551, C1 1453, C2 1355, C3 1242, D1 1141, D2 1025, D3 909. The same 55-DTR-per-point rule is
applied, with a maximum of 9.

| weaker ↓ / stronger → | A1  | A2  | A3  | B1  | B2  | B3  | C1  | C2  | C3  | D1  | D2  |
| --------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A2**                | 7   |     |     |     |     |     |     |     |     |     |     |
| **A3**                | 9   | 5   |     |     |     |     |     |     |     |     |     |
| **B1**                | 9   | 7   | 2   |     |     |     |     |     |     |     |     |
| **B2**                | 9   | 9   | 4   | 2   |     |     |     |     |     |     |     |
| **B3**                | 9   | 9   | 6   | 3   | 2   |     |     |     |     |     |     |
| **C1**                | 9   | 9   | 8   | 5   | 4   | 2   |     |     |     |     |     |
| **C2**                | 9   | 9   | 9   | 7   | 5   | 4   | 2   |     |     |     |     |
| **C3**                | 9   | 9   | 9   | 9   | 7   | 6   | 4   | 2   |     |     |     |
| **D1**                | 9   | 9   | 9   | 9   | 9   | 7   | 6   | 4   | 2   |     |     |
| **D2**                | 9   | 9   | 9   | 9   | 9   | 9   | 8   | 6   | 4   | 2   |     |
| **D3**                | 9   | 9   | 9   | 9   | 9   | 9   | 9   | 8   | 6   | 4   | 2   |

The bands are wide (D3 is everything under 1000, A2 spans 350 points), so the rule by DTR difference is fairer.
In the middle of the table this works out to about 2 points per class step, where the FLTT table gives about 1.

## Alternative: the first calculated tables (from DTR win chances alone)

These were the first tables, worked out before the check against real games. Each band is represented by the
median DTR of its active players (see above). The DTR win chance, `1 / (1 + 10^(−difference / 150))`, is turned
into a chance of winning a single point, assuming every point is independent and matches are best of 5 sets to 11.
For each pair, the head start is the whole number of points that brings the stronger player closest to 50%.

The real Coupe Felten results (Result 2) agree with these tables up to a gap of about 300 DTR. For bigger gaps
the head starts here are too small: with them the stronger player would still win most games.

### By band

| weaker ↓ / stronger → | A1  | A2  | A3  | B1  | B2  | B3  | C1  | C2  | C3  | D1  | D2  |
| --------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A2**                | 5   |     |     |     |     |     |     |     |     |     |     |
| **A3**                | 7   | 4   |     |     |     |     |     |     |     |     |     |
| **B1**                | 7   | 5   | 2   |     |     |     |     |     |     |     |     |
| **B2**                | 7   | 6   | 4   | 2   |     |     |     |     |     |     |     |
| **B3**                | 8   | 6   | 5   | 3   | 2   |     |     |     |     |     |     |
| **C1**                | 8   | 7   | 5   | 4   | 3   | 2   |     |     |     |     |     |
| **C2**                | 8   | 7   | 6   | 5   | 4   | 3   | 2   |     |     |     |     |
| **C3**                | 8   | 7   | 6   | 6   | 5   | 5   | 4   | 2   |     |     |     |
| **D1**                | 8   | 8   | 7   | 6   | 6   | 5   | 5   | 4   | 2   |     |     |
| **D2**                | 9   | 8   | 7   | 7   | 6   | 6   | 5   | 5   | 4   | 2   |     |
| **D3**                | 9   | 8   | 7   | 7   | 7   | 6   | 6   | 6   | 5   | 4   | 2   |

### By DTR difference

| DTR difference | Head start |
| -------------- | ---------- |
| under 40       | 0          |
| 40–89          | 1          |
| 90–149         | 2          |
| 150–219        | 3          |
| 220–319        | 4          |
| 320–439        | 5          |
| 440–639        | 6          |
| 640–949        | 7          |
| 950–1499       | 8          |
| 1500 and more  | 9          |

## All versions in DTR differences

### The FLTT table today, converted to DTR differences

Each class is represented by the median DTR of its active players (see above). Below the A classes (the
Coupe Felten only allows players under 1800 anyway), the FLTT table converts very evenly: about 1 point per
100 DTR, but at least 2 once the classes differ.

| DTR difference | Head start |
| -------------- | ---------- |
| under 50       | 0          |
| 50–149         | 2          |
| 150–249        | 3          |
| 250–349        | 4          |
| 350–449        | 5          |
| 450–549        | 6          |
| 550–649        | 7          |
| 650–749        | 8          |
| 750 and more   | 9          |

Limits of this conversion:

- It is approximate. Two players 50 DTR apart can be in the same class (0 points) or in neighbouring
  classes (2 points).
- It does not work for the A classes. The FLTT table gives A1, A2 and A3 the same head starts even though
  their median DTR is about 660 points apart.

### Side by side

Head start at a given DTR difference:

| DTR difference | FLTT today (converted) | First calculation | From real results |
| -------------- | ---------------------- | ----------------- | ----------------- |
| 50             | 2                      | 1                 | 1                 |
| 100            | 2                      | 2                 | 2                 |
| 150            | 3                      | 3                 | 3                 |
| 200            | 3                      | 3                 | 4                 |
| 250            | 4                      | 4                 | 5                 |
| 300            | 4                      | 4                 | 6                 |
| 350            | 5                      | 5                 | 7                 |
| 400            | 5                      | 5                 | 7                 |
| 450            | 6                      | 6                 | 8                 |
| 500            | 6                      | 6                 | 9                 |
| 600            | 7                      | 6                 | 9                 |
| 700            | 8                      | 7                 | 9                 |
| 800            | 9                      | 7                 | 9                 |
| 1000           | 9                      | 8                 | 9                 |

Up to about 150 DTR, all three versions agree. Beyond that, the real results call for clearly more head start
than the FLTT table gives: at 300 DTR, 6 points instead of 4.

## German text for the DëschtennisRating doc

> **Handicap-System**
>
> Bei Spielen nach dem Handicap-System gibt der Spieler mit der höheren DTR seinem Gegner in jedem Satz eine
> Punktvorgabe. Ein Satz beginnt also nicht bei 0:0, sondern zum Beispiel bei 0:4. Er wird wie gewohnt bis
> 11 Punkte mit 2 Punkten Abstand gespielt.
>
> Die Höhe der Vorgabe hängt nur vom Unterschied zwischen den beiden DTR-Werten ab. Maßgebend ist die DTR, die am
> Spieltag gilt.
>
> | DTR-Unterschied | Punktvorgabe |
> | --------------- | ------------ |
> | unter 30        | 0            |
> | 30–79           | 1            |
> | 80–139          | 2            |
> | 140–189         | 3            |
> | 190–249         | 4            |
> | 250–299         | 5            |
> | 300–349         | 6            |
> | 350–409         | 7            |
> | 410–464         | 8            |
> | ab 465          | 9            |
>
> Die Vorgabe beträgt höchstens 9 Punkte. Im Entscheidungssatz werden die Seiten gewechselt, sobald der Spieler,
> der die Vorgabe aufholen muss, 5 Punkte erzielt hat.
>
> In der Coupe Félix Felten sind nur Spieler spielberechtigt, deren DTR am 1. August unter 1800 Punkten liegt
> und die am Spieltag mindestens 16 Jahre alt sind.
>
> _Hintergrund:_ Die Tabelle beruht auf über 1.600 Spielen der Coupe Félix Felten aus den Saisons 2025-26 und
> 2026-27. Ein Punkt Vorgabe gleicht im Schnitt etwa 55 DTR-Punkte Unterschied aus. Bis zu einem Unterschied von
> rund 470 Punkten haben damit beide Spieler annähernd die gleiche Siegchance. Bei größeren Unterschieden bleibt
> der Spieler mit der höheren DTR trotz der Höchstvorgabe von 9 Punkten Favorit.

## Limits and open questions

- Only 211 of the games with DTR had a gap above 400, and in those the head start was at most 9. How a larger
  head start would play out is not known.
- DTR at the start of 25/26 was a first estimate from FLTT classes, so the early 25/26 games are less precise.
- The rule is based on the current DTR win-chance formula. If that formula changes, the 55 DTR per point
  should be checked again.
- The rule could be checked again at the end of 26/27 with a full season of games.
