---
'@astryxdesign/core': patch
---

[feat] Table: cells draw the table's borders, so a pinned column's divider and column line stay with the column while the table scrolls, and pinned columns no longer read computed styles on each render. A border you set on a `TableRow`, `TableHeader`, `TableBody` or `TableFooter`, or in a theme's styles for them, still draws. What looks different: borders on touching sides of two cells or rows no longer merge, so both lines draw, one beside the other (set the line on one side only to keep one); a cell's own border now wins over its row's, whatever their widths; a 1 px border or a border colour on a row now shows instead of the default divider, and `border: 0` on a row removes its divider; an open detail panel (`useTableRowExpansion`) draws the theme's standard divider even when the rows' cells have a border of their own; the header row is 0.5 px taller and the last row 0.5 px shorter. A row border needs Table's own parts to draw: use `TableRow` in place of a plain `<tr>`, whose border no longer shows in a Table with row dividers, and `TableCell` in place of a plain `<td>`, which draws none of its row's border.

@cixzhang
