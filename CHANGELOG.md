# Changelog

## 1.1.1
- **Map images work again.** CARTO, where the map's background came from, now requires an API key and stamps "API key required" on every image without one. The map now uses OpenStreetMap's own images, which need no key. Atelier identifies itself to OpenStreetMap as their tile policy asks, and the credit is shown on the map.
- **Settings › Map › Map images**: keep OpenStreetMap, switch back to CARTO Voyager with a free CARTO key (stored in your Keychain), or use any other tile service's address. If something's missing, the map says why and uses OpenStreetMap meanwhile.
- In dark mode the map is darkened to match.

## 1.1.0
- New **Residency focus** detail: Time and space, Project-based, Public engagement or Work exchange, read from each page's wording, with the quote it came from and how sure Atelier is.
- Filter Discover, Opportunities and Map by focus: **Time & space**, **Time & space or not stated**, or **Project or duties required**. Atelier remembers the filter you chose.
- Time and space residencies get a badge on their cards. **Time & space?** means the page only hinted at it.
- Opportunities you saved before this version get a focus from the page text Atelier already has. You can set the focus yourself when adding an opportunity by hand.
- Web search suggestions include a time and space residency search.
- **Map**: residencies are placed automatically from their listing's location, or from the page text when there isn't one, with no button to press. Each place shows a number for how many opportunities are there, and nearby places merge into one number when you zoom out. Click a number to see those opportunities beside the map. Rough placements (a whole state or country) say so, and **Move** puts anything in the right spot.
- The map shows all residencies by default. Choose **Saved and applying**, **New in Discover** or **Everything, including grants** instead.
- Updates no longer need a GitHub token, now that the repository is public.

## 1.0.0
- Discover residencies, grants and open calls from ArtConnect, Res Artis, Art Infoland, Artist Communities Alliance, Rivet, TransArtists, Artenda and Piney Wood Atlas, plus your own sources, pasted links, entries by hand, web searches and Instagram #artistresidency (browse and capture, or the Graph API).
- Every detail shows where it came from, when it was last checked, and whether to verify it. Saved opportunities are re-checked and changes are flagged; your own edits are never overwritten.
- Fit explanations from your artist profile, goals and priorities, with an optional AI explanation.
- Applications with materials checklists, tailored proposal copies (your original never changes), answers with word and character limits, work samples, recommendation requests, and a review that you must confirm before anything goes out.
- Portfolio library, reusable proposals with a guided form and versions, and saved application text.
- Calendar with export to Apple Calendar, and a map that lists online opportunities separately.
- Optional AI (Ollama on your Mac, Claude with your API key, or an OpenAI-compatible server), off by default, with an activity log.
- Daily automatic backups, one-click restore, readable export, and in-app updates from GitHub releases.
