# LaneSheet

LaneSheet runs a small summer league swim meet from one file. It needs no internet, no install and no account.

## Start

Copy `index.html` to the computer and double click it. It opens in your web browser.

To practice first, press **Try a practice meet**. Every name in it is made up.

## Run a meet

Work through the screens from left to right.

1. **Meet**: name, date, pool length, lanes and points for each place.
2. **Swimmers**: import a CSV list or add swimmers by hand.
3. **Events**: add each event in swimming order.
4. **Entries**: choose who swims. A blank seed time means NT, no time.
5. **Heats**: press Seed, then print the heat sheets.
6. **Results**: type each time and press Enter.
7. **Scores**: team totals, with a note until every result is in.
8. **Print**: heat sheets, results, team scores and award labels.

### Typing results

| Type | You get |
| --- | --- |
| `3245` or `32.45` | 32.45 |
| `10532` or `1:05.32` | 1:05.32 |
| `D` or `DQ` | Disqualified |
| `N` or `NS` | No show |

Enter and the down arrow save the time and go to the next lane. The up arrow goes back. Escape brings back the saved time. Always include the hundredths. LaneSheet asks you to check a time that looks far too fast or too slow, but it still saves it.

### Late entries

Add the swimmer on the Entries screen, then give them an open lane on the Heats screen. Seeding an event again also works, but it erases any results already in that event, so LaneSheet asks first.

### Swimmer list

The first row needs the headings `Name,Age,Gender,Team`, in any order. Gender is F or M. LaneSheet shows every row it cannot use, with the row number and the reason, before it adds anyone. See `samples/swimmers.csv`.

## Saves

Every meet is its own numbered save. LaneSheet saves after every change, in that browser on that computer.

When you open LaneSheet it asks which meet you want. Each one shows its label, meet date, the date and time it was last saved, its save number, and the computer it was made on. Press **All meets** at the top to come back to this list. Reloading the page stays in the meet you have open.

* **Label**: a name to help you find a meet, such as "Morning session".
* **Save a labeled copy**: keeps the meet exactly as it is now, for example before the relays, while you carry on.
* **Save number**: in 48271-3, 48271 is the computer and 3 is its third save.
* **This computer**: a web page can see the kind of computer and browser, but not the computer's own name. LaneSheet gives each browser a random number, and you can type a name for the computer. This stays on the computer and in your save files.

### Save folder

In Chrome or Edge, press **Pick a save folder** and make a new folder, such as LaneSheet inside Documents. LaneSheet puts a file there for every meet and updates it after each change. The file name has the save number, label, date and time. The browser may ask you to allow this again when you reopen LaneSheet.

If the folder cannot be reached, LaneSheet tells you and keeps saving in the browser. Meets found in the folder that are not in this browser appear in the list. Opening one makes a new save and leaves that file unchanged.

Safari and Firefox cannot save to a folder by themselves. Press **Save meet file** there.

### Keep the meet safe

If saving in the browser fails, a red bar appears. Browser saves are lost if someone clears the browser's data or uses a private window, so use a save folder, or press **Save meet file** at the end. Open that file on another computer with **Open meet file**. Save files hold children's names and ages, so share them with care.

Use one window for each meet. LaneSheet warns you if the same meet is changed in two.

## The rules it follows

* Times are whole hundredths of a second, so there is no rounding.
* The fastest heat swims last. Lanes fill by speed: 4, 5, 3, 6, 2, 7, 1, 8 in an 8 lane pool and 3, 4, 2, 5, 1, 6 in a 6 lane pool.
* Swimmers with no time are seeded slowest. Equal seed times keep the order they were entered.
* If the first heat would have fewer than 3 swimmers, some move down from the next heat. Removing or placing people by hand after seeding can still leave a small heat, and the Heats screen says so.
* Places count every heat together. Tied swimmers share the place and split the points for the places they cover. If two tie for second, both are second, and the next swimmer is fourth.
* DQ and NS get no place and no points.
* Every relay and swimmer that places can score. There is no limit for each team.

## Award labels

Labels fit US Letter sheets with 30 labels (2⅝ by 1 inch) or 10 labels (4 by 2 inches). Print at 100% scale with headers and footers off, and try plain paper first. Relays get one label for each of the four swimmers.

## Tests

The tests need Node 22 or newer and no packages.

```
node --test
node tests/browser.js
```

The first checks times, seeding with 1 to 25 entries, ties, scoring, CSV and meet files. The second runs a whole meet in Google Chrome with real clicks and key presses, and checks the printed pages. If Chrome is not in the usual Mac place, set `CHROME` to its path. Add a folder name to the second command to keep screenshots and PDFs.

## Not in this version

Timing system connections, and file formats from other products.

## License

MIT. See `LICENSE`.
