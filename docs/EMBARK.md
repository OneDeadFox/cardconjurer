# Embark / Dungeon room modules

This guide covers the custom Embark card layout in CardConjurer, including manual editing, saving a reusable template and generating cards from a CSV. It describes the implementation on the `v1-development` branch, as of December 19, 2026.

## Quick reference

For the established five-row Embark template, put one of these values in the spreadsheet's `Dungeon Rooms` column:

| Rooms | Dungeon Rooms cell | Arrangement |
| --- | --- | --- |
| 5 | `1;2;3;4;5` | No split rows |
| 6 | `1;2\|3;4;5;6` | Split row 2 |
| 6 | `1;2;3\|4;5;6` | Split row 3 |
| 6 | `1;2;3;4\|5;6` | Split row 4 |
| 7 | `1;2\|3;4\|5;6;7` | Split rows 2 and 3 |
| 7 | `1;2\|3;4;5\|6;7` | Split rows 2 and 4 |
| 7 | `1;2;3\|4;5\|6;7` | Split rows 3 and 4 |
| 8 | `1;2\|3;4\|5;6\|7;8` | Split all three middle rows |

The backslashes in the rendered table only escape the Markdown table separator. **Do not type backslashes into Excel.** The following is the eight-room cell exactly as it should be entered:

```text
1;2|3;4|5;6|7;8
```

- A semicolon (`; `, without the space) starts a new row.
- A vertical bar (`|`) separates two rooms on the same row.
- Each number refers directly to an ability column. `1` means `Ability` (or `Ability 1`); `2` means `Ability 2`, and so on.
- Ability 1 is **not ignored**. Include it as the first room when it contains your introductory Embark trigger.
- The first and last rows of the five-row template must remain unsplit. Rows 2, 3 and 4 can contain one or two rooms each.

## 1. Prepare the template

If you already have the established Embark project, load that instead of rebuilding it.

1. Open the card creator and go to **Frame Design → Save Tools → Frame Designer Projects**.
2. Select the saved Embark project and click **Load Project**. On a new computer, use **Import Project** to import the previous `.ccproject` backup first.
3. Go to **Frame Design → Custom Layouts → Dungeon**. The room editor is available when the spatial dungeon room-module layout is active.
4. Confirm that the layout has five distinct rows, that the artwork opening is on the left of the upper rows, and that the bottom room spans the intended rules area.
5. In the Art editor, check that artwork fits the left opening. Restore or adjust the template's art bounds if the opening is incorrect.
6. Confirm the base frame, title, type line, rules background, pipeline, mana cost, collector information and any other components are positioned correctly.

To design a fresh template, start with the custom dungeon room-module layout (the editor identifies it as **Room modules (prototype)**). The older dungeon layout is a separate system; its controls and CSV behavior are not interchangeable with the module layout.

The CSV importer uses the existing row positions of your saved project as its starting geometry. It reconfigures rooms within those rows. It does not create an entirely new dungeon from the CSV alone.

## 2. Edit room geometry manually

In **Frame Design**, select **Layout Fields** mode and show the rules-range/layout highlights. In the Dungeon panel, select a room by name.

- Drag a room highlight to move it; drag an edge or corner handle to resize it. Nearby room edges snap together.
- Enter exact X, Y, Width and Height in the Dungeon panel when precision is needed. These values are card pixels.
- **Add room** creates a room; **Duplicate room** copies the selected room and its text settings; **Delete room** removes the room and its associated text field.
- Room dimensions are free-form, not limited to a grid.
- Edit room text in the Text tab by selecting the appropriate Room field. The CSV importer automatically names the resulting rooms sequentially, so room names do not determine CSV mappings.

For an Embark template, align the walls with the frame pipeline. Existing compatible pipeline material may automatically align the outer dungeon envelope to the frame, while retaining the footer's upper boundary. Preview after resizing or changing the pipeline.

### Doorways

Doors are generated automatically where rooms touch vertically (along the horizontal wall between rows). Each door is centered in the shared span and uses a white downward-pointing triangle. Side-by-side rooms in the same row do not receive connecting doorways. If a doorway is missing, check that the adjacent rows actually touch.

## 3. Automatic text sizing and spacing

The Dungeon panel has three independent locks/fitting controls.

| Control | Effect |
| --- | --- |
| Lock dungeon layout | Prevents accidental replacement of the dungeon by another frame layout. |
| Lock overall dungeon height | Saves the current total height so autofit redistributes the space within it. |
| Lock selected room position and size | Keeps the selected room's geometry fixed during editing and autofit. |
| Auto-fit room heights and use a uniform text size | Measures the contents, adjusts room heights and selects a shared text size. Turning it off restores the previous heights for unlocked rooms and the previous font fitting settings. |

For the usual Embark template, establish the desired overall bounds first, lock the height, and then enable autofit. Only lock individual rooms that must not move. Rooms sharing a row should retain the same height.

### Room padding

All padding inputs are in card pixels.

- **Selected room padding**: adjusts the base inset for the selected room.
- **All-room padding** → **Apply padding to all rooms**: applies a common base inset and clears individual base overrides.
- **Vertical padding**: allows independent top and bottom padding, overriding the base vertical inset.
- **Distribute extra vertical space evenly**: treats the specified top and bottom values as minimum padding and distributes spare vertical space to balance the text.
- Use **Apply vertical padding to all rooms** to apply shared vertical settings.

Autofit accounts for available room space, and the renderer also reserves clearance near doorway markers. Check unusually long text, tight padding and locked rooms in the preview. If the Dungeon panel reports that text exceeds the available height, shorten the text, reduce padding or unlock and enlarge rooms.

## 4. Walls, corners and colors

### Pipeline-matched walls

The established Embark design uses the card pipeline as the wall material. Compatible pipeline artwork is sampled for matching wall edges, thickness, bevels and junctions.

In **Frame Design → Template Colors**, choose or create a pipeline asset family:

1. Enable **custom family color switching**.
2. Select the family and the correct upload color; upload the corresponding pipeline image. Repeat for each production color. Include a multicolor variant if needed.
3. Choose the actual pipeline layer and select **Single color or blended two colors** when a full-width asset is intended.
4. Click **Link Layer to Family**. Existing stock components can also use **Automatically color recognized stock elements from CSV** where supported.
5. Save the project after linking assets.

Use the same source layout for all color variants. For a full-width pipeline family with two colors, CardConjurer generates the wall system in both colors and blends the right color above the left using the existing right-half mask. You do not need separate manually cut right-half versions of those full-width images. Three or more colors request the multicolor variant. Preview the rules background and other frame elements as well; custom assets must have their own appropriate families where necessary.

### Custom wall texture

When using the non-pipeline wall renderer, upload an image in **Dungeon → Wall texture**. This is a full-card texture sampled through the wall shapes. The wall outline is rendered separately. Select **Custom texture** in the dungeon color selector when using the uploaded texture, or click **Remove uploaded texture** to remove it.

For the established pipeline-matched Embark layout, change the pipeline color family instead; the pipeline renderer takes precedence over the generic texture appearance. Large embedded textures may exceed browser storage limits.

### Wall junctions

In Layout Fields mode, double-click a corner handle at a room junction to open **Wall corner**. Available shapes include Square, Rounded, Beveled, Inward cut and the four T orientations. Adjust the corner size in pixels. Shared corners update together.

The **Transition** controls let you select a wall end, enable **Fade this end into the background**, and set a fade length in pixels. Use **Reset corner** to restore the default shape. Preview corners using the actual wall material and frame, especially where walls meet rounded title/type-line edges.

## 5. Save and back up the template

In **Frame Design → Save Tools → Frame Designer Projects**:

1. Enter a project name, such as `Embark`, and click **Save Project** (or **Save as New** to keep a separate version).
2. Select that saved project and use **Export Selected** to back it up as a `.ccproject`.
3. Keep this backup with the artwork and custom pipeline source images. On another computer, **Import Project** restores the editable project; importing the asset library alone is not a substitute for the project.
4. Load the saved project once and verify the layout, locks, padding, corner settings and color families before using it in a batch.

The repository contains the application code; the saved local project and custom artwork may not be present in a fresh clone.

## 6. CSV import fields

Use the same saved project name in the `Template` column for every Embark card that shares this layout.

| Column | Example / purpose |
| --- | --- |
| Name | Ravenous Like Like |
| Template | Embark (must match the saved project name) |
| Color Identity | U, GW, BG, etc. |
| Mana Cost | `{2}{u}` |
| Rarity | Rare |
| Type Line | Full type line, or map the separate supertype/card type/subtype columns |
| Power / Toughness | When appropriate for the card |
| Ability (or Ability 1) | Introductory Embark trigger / first room |
| Ability 2 through Ability 8 | Further room text, according to the room mapping |
| Dungeon Rooms | `1;2\|3;4;5\|6;7` (omit backslashes when entering the cell) |
| Art File | Exact artwork basename or filename; may include a relative subfolder |
| Card # | Printed collector number, e.g. 054/330 |
| Output Filename | Optional unique export name, e.g. 054 Ravenous Like Like |

Do not set `Frame Type` or `Frame Variant` on a row that uses a named saved `Template`; the importer rejects that combination.

The combined workbook headers `Ability 4/Boss Ability` and `Ability 5/Loot Box` are supported by the current importer: when a row has a nonempty mapped `Dungeon Rooms` cell, their default mappings are redirected to Ability 4 and Ability 5. Without that cell they retain their Boss-oriented meanings, so fill it for every Embark card. Dedicated Ability 4 and Ability 5 columns in a normalized CSV are also supported. Do not map two competing columns to the same ability.

The mapping is explicit: for example, `1;2;3;4|5;6` draws Ability 1 in row 1, Ability 2 in row 2, Ability 3 in row 3, Abilities 4 and 5 in row 4, and Ability 6 in row 5. An ability not referenced in the mapping is not drawn in a room. A referenced but empty ability produces an empty room rather than silently moving the next ability up.

### Example: all eight rooms

```text
Row 1:    [ Ability 1 ]
Row 2:    [ Ability 2 | Ability 3 ]
Row 3:    [ Ability 4 | Ability 5 ]
Row 4:    [ Ability 6 | Ability 7 ]
Row 5:    [ Ability 8 ]
```

Here Ability 1 is the opening text and the last room is Ability 8. The upper rows sit beside the artwork; the bottom row spans the rules area in the established Embark project.

### Generate a batch

1. Export the selected spreadsheet data as a UTF-8, comma-separated CSV with one header row. Preserve quoted multiline abilities and CardConjurer text codes.
2. Open the CSV Import area in CardConjurer, upload the CSV and review the column mappings.
3. Click **Select Art Folder** and select the folder with the corresponding artwork. The importer can resolve common image extensions when the spreadsheet contains only the basename.
4. Select an Embark row and click **Preview Selected Card**. Check the rooms, text, pipelines, colors, artwork and collector information.
5. Try at least a five-room card and an eight-room card before using **Generate and Download CSV Batch**.
6. Inspect the exported images and any importer warnings. Use unique output filenames if cards share names or if artwork IDs and collector numbers differ.

## 7. Current limitations and troubleshooting

- **Fixed number of rows in CSV:** The importer requires the number of semicolon-separated entries to match the distinct rows saved in the template. The established template has five rows, so the current supported range is five to eight displayed rooms. The manual editor is not subject to this five-row limit. Four-row automatic generation is not implemented for the established template.
- **Only middle rows split:** The importer permits a maximum of two rooms in rows 2, 3 and 4. The five-row template cannot split rows 1 or 5.
- **Ability indices:** The parser accepts numbers 1–12, but only referenced abilities are displayed, and the established template still has at most eight slots. The current workbook uses eight ability columns.
- **Flavor text:** The dungeon-specific importer returns after assigning room text; it does not automatically append the ordinary Flavor Text column. Decide where to place flavor text before production (for example, explicitly include it with the intended room text, if appropriate). A dedicated four-row-plus-flavor layout has not been implemented.
- **Missing room layout:** A blank Dungeon Rooms cell retains the template's existing room arrangement and assigns abilities sequentially. It can also bypass the combined Boss/Embark column redirection. Populate it explicitly.
- **Unknown saved project:** Load/import the project on this device and check that its name matches the Template column. The application recognizes saved project names, not paths to backup files.
- **Unchanged or wrong colors:** Check Color Identity, the linked asset families, their variants and the selected layer's color behavior. Re-save the project before importing.
- **Missing text or wrong room:** Check that every intended ability number appears in Dungeon Rooms and that the relevant column is mapped. Avoid duplicate numbers unless you deliberately want repeated text.
- **Missing artwork:** Check the selected art folder and explicit Art File value. The collector number may differ from the original artwork identifier.

## Implementation reference

This guide is based on:

- [Dungeon geometry, controls, wall rendering and CSV room mapper](../js/dungeonModules.js)
- [Corner controls](../js/dungeonCorners.js)
- [Template color families and pipeline blending](../js/templateThemes.js)
- [CSV mappings and validation](../js/csvImport.js)
- [Card building and batch artwork import](../js/csvCardBuilder.js)
- [Creator interface](../creator/index.html)

Update this guide when the CSV importer gains variable row counts, a dedicated Embark flavor-text field, or when template controls change.
