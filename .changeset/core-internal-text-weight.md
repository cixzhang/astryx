---
'@astryxdesign/core': patch
---

[chore] Internal: Text, Heading and Button share the name of the theme token that sets their text weight, and an internal entry carries the hook that reads it, so Astryx's own packages can match an icon to the text around it. Apps import nothing new, and no component renders differently.

@cixzhang
