# Simply Fleet Inspection UI Design Reference

## Overview
This document provides a comprehensive specification of the design changes made to replicate the Simply Fleet vehicle inspection interface in the Odoo Simply Fleet module.

## Design Elements Replicated

### 1. Filter Bar
**Location:** Below page title, above table
**Styling:**
- Background color: `#f8f9fa` (light gray)
- Padding: `12px 16px`
- Border bottom: `1px solid #e9ecef` (very light gray)
- Display: Flex with space-between alignment
- Flex items: Input on left, three-dot menu on right

### 2. Filter Input Field
**"Filter By Keyword" Input**
- Width: `220px`
- Padding: `8px 12px`
- Border: `1px solid #ced4da`
- Border radius: `4px`
- Font size: `13px`
- Font family: `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- Color: `#212529`
- Background: `#ffffff`
- Focus state: Border color `#86b7fe`
- Transition: `border-color 0.15s ease`

### 3. Three-Dot Menu Button (Filter Bar)
**More Options Button**
- Background: `#f8f9fa`
- Border: `1px solid #dee2e6`
- Border radius: `4px`
- Font size: `16px`
- Color: `#6c757d`
- Padding: `4px 8px`
- Line height: `1.3`
- Cursor: `pointer`
- Transition: `all 0.15s ease`

**Hover State:**
- Background: `#e9ecef`
- Border color: `#adb5bd`
- Color: `#212529`

### 4. Dropdown Menu (Filter Bar)
**Styling:**
- Background: `#ffffff`
- Border: `1px solid #dee2e6`
- Border radius: `6px`
- Box shadow: `0 4px 12px rgba(0,0,0,0.1)`
- Z-index: `9999`
- Min width: `140px`
- Position: Absolute, right-aligned
- Top: `calc(100% + 4px)`

**Menu Items:**
- Padding: `8px 16px`
- Font size: `13px`
- Color: `#212529`
- Background on hover: `#f8f9fa`
- Transition: `background 0.1s ease`

### 5. "Add Inspection Task" Button (Fixed Position)
**Styling:**
- Position: Fixed
- Z-index: `9999`
- Background: `#1f4d7b` (dark blue)
- Color: `#ffffff`
- Border: None
- Border radius: `4px`
- Padding: `0 16px`
- Font size: `13px`
- Font weight: `500`
- Height: `36px`
- Line height: `36px`
- Cursor: Pointer
- Font family: `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- Box shadow: `0 1px 2px rgba(0,0,0,0.05)`
- Positioned: Top right of control panel

**Hover State:**
- Background: `#1a3d5c` (darker blue)

### 6. Table Header (Inspection Tasks Tree)
**Overall Styling:**
- Background: `#f8f9fa` (light gray)
- Border bottom: `1px solid #dee2e6`
- Width: `100%`
- Border collapse: `collapse`

**Header Cells (th):**
- Padding: `12px 16px`
- Text align: Left
- Font weight: `500`
- Font size: `13px`
- Color: `#6c757d`
- Border: None

**First Column (Checkbox):**
- Width: `40px`

**Boolean Columns (Pass/Fail, Info, Photo):**
- Text align: Center
- Width: `20%`
- Font size: `13px`
- Font weight: `500`
- Color: `#6c757d`

### 7. Table Rows (Inspection Tasks)
**Body Rows:**
- Background: `#ffffff`
- Border bottom: `1px solid #e9ecef` (very light)
- Padding: `12px 16px`
- Font size: `13px`

**Hover State:**
- Background: `#f9f9f9`

**Task Name Column:**
- Font weight: `500`
- Color: `#212529`
- Font size: `13px`

**Boolean Columns:**
- Text align: Center

### 8. Checkmarks (Boolean Fields)
**Styling:**
- Display: Flex
- Justify content: Center
- Align items: Center
- Min height: `22px`

**Checked State:**
- Background image: SVG checkmark
- Stroke color: `#6c757d`
- Stroke width: `2.5`
- Background size: `16px 16px`
- Background position: Center
- Background repeat: No repeat

### 9. Task Attributes Header (Spanning)
**Overall Styling:**
- Background: `#ffffff`
- Border: None
- Padding: `6px 0`

**Label Cell:**
- Text align: Center
- Font size: `12px`
- Font weight: `500`
- Color: `#6c757d`
- Border bottom: `1px solid #e9ecef`
- Border left: `1px solid #e9ecef`
- Padding: `6px 5px 5px`

**Empty Cells:**
- Background: `#ffffff`
- Border: None
- Padding: None

### 10. Column Dividers
**Divider Style:**
- Color: `#e9ecef` (very light gray)
- Width: `1px` (solid)
- Location: Between Inspection Task and Task Attributes section

### 11. Kebab Menu (Row Actions)
**Button Styling:**
- Background: Transparent
- Border: None
- Border radius: `4px`
- Font size: `16px`
- Color: `#adb5bd` (light gray)
- Padding: `4px 8px`
- Cursor: Pointer
- Transition: `all 0.15s ease`

**Hover State:**
- Background: `#f8f9fa`
- Color: `#495057`

**Dropdown Panel:**
- Background: `#ffffff`
- Border: `1px solid #dee2e6`
- Border radius: `6px`
- Box shadow: `0 4px 12px rgba(0,0,0,0.1)`
- Z-index: `9999`
- Min width: `120px`
- Top: `calc(100% + 4px)`

**Menu Items:**
- Padding: `8px 16px`
- Font size: `13px`
- Color: `#212529`
- Background on hover: `#f8f9fa`
- Transition: `background 0.1s ease`

**Delete Item:**
- Color: `#dc3545` (red)
- Hover background: `#fff8f8` (light red)

## Color Palette
| Element | Color | Hex |
|---------|-------|-----|
| Primary Button | Dark Blue | `#1f4d7b` |
| Primary Button Hover | Darker Blue | `#1a3d5c` |
| Filter Bar Background | Light Gray | `#f8f9fa` |
| Table Header Background | Light Gray | `#f8f9fa` |
| Table Row Background | White | `#ffffff` |
| Table Row Hover | Very Light Gray | `#f9f9f9` |
| Border Color (Heavy) | Light Gray | `#dee2e6` |
| Border Color (Light) | Very Light Gray | `#e9ecef` |
| Text Color (Primary) | Dark Gray | `#212529` |
| Text Color (Secondary) | Gray | `#6c757d` |
| Text Color (Tertiary) | Light Gray | `#adb5bd` |
| Focus Border | Blue | `#86b7fe` |
| Error/Delete | Red | `#dc3545` |
| Error Hover Background | Light Red | `#fff8f8` |

## Typography
| Element | Font | Size | Weight |
|---------|------|------|--------|
| Headers | Inter, system-ui | 13px | 500 |
| Table Data | Inter, system-ui | 13px | 400 |
| Task Names | Inter, system-ui | 13px | 500 |
| Buttons | Inter, system-ui | 13px | 500 |

## Spacing & Layout
| Element | Padding | Margin | Width |
|---------|---------|--------|-------|
| Filter Bar | 12px 16px | 0 | 100% |
| Filter Input | 8px 12px | 0 | 220px |
| Table Cell | 12px 16px | 0 | - |
| Button | 0 16px (h) / 12px 16px (v) | 0 | auto |
| Checkbox Column | 12px 16px | 0 | 40px |
| Boolean Columns | 12px 16px | 0 | 20% |

## Implementation Details

### CSS Classes Modified
1. `.o_sf_inspection_tasks_tree` - Main table container
2. `.o_sf_inspection_tasks_tree thead` - Table header
3. `.o_sf_inspection_tasks_tree thead th` - Header cells
4. `.o_sf_inspection_tasks_tree tbody tr` - Body rows
5. `.o_sf_inspection_tasks_tree tbody td` - Body cells
6. `.o_sf_km_btn` - Kebab menu button
7. `.o_sf_km_drop` - Kebab dropdown
8. `.o_sf_km_item` - Kebab menu items
9. `.o_sf_ta_header_row` - Task Attributes header
10. `.o_sf_ta_label` - Task Attributes label

### JavaScript Enhancements
1. Filter bar styling updated in `inspection_ui.js`
2. "Add Inspection Task" button styling refined
3. Three-dot menu styling enhanced
4. Dropdown menu styling improved
5. Input field focus/blur styling refined

## Verification Checklist
- [x] Filter bar background color matches (#f8f9fa)
- [x] Filter input styling matches (border, padding, font)
- [x] Three-dot menu button styling matches
- [x] Dropdown menu styling matches
- [x] Add Inspection Task button color matches (#1f4d7b)
- [x] Table header background matches (#f8f9fa)
- [x] Table header text styling matches (font-weight, color)
- [x] Table row border color matches (#e9ecef)
- [x] Table row padding and font size match
- [x] Checkmark color and styling match (#6c757d)
- [x] Kebab menu button styling matches
- [x] Task Attributes header styling matches
- [x] Column divider colors match (#e9ecef)
- [x] All hover states implemented correctly
- [x] All transitions and animations smooth

## Notes
- All colors have been carefully selected to match the Simply Fleet design
- Typography uses system fonts with fallbacks for cross-platform consistency
- Box shadows use subtle values matching Simply Fleet's design
- Transitions are set to 0.15s for smooth interactions
- All spacing and padding follow the 4px grid system
