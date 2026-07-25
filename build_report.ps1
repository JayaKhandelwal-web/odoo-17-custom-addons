# Builds Project_Hourly_Report.xlsx via Excel COM automation
$ErrorActionPreference = "Stop"
$outPath = "C:\Users\windows\Desktop\Claude\Project_Hourly_Report.xlsx"
if (Test-Path $outPath) { Remove-Item $outPath -Force }

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$wb = $excel.Workbooks.Add()
while ($wb.Worksheets.Count -lt 3) {
    $wb.Worksheets.Add([System.Reflection.Missing]::Value, $wb.Worksheets.Item($wb.Worksheets.Count)) | Out-Null
}

function Style-Header($ws, $rangeAddr) {
    $r = $ws.Range($rangeAddr)
    $r.Font.Bold = $true
    $r.Font.Name = "Arial"
    $r.Font.Color = 0xFFFFFF
    $r.Interior.Color = 0x8B4513  # BGR: dark blue-ish (Excel uses BGR)
    $r.Interior.Color = 0x704214
    $r.HorizontalAlignment = -4108 # center
    $r.Borders.LineStyle = 1
}

function Style-Title($ws, $rangeAddr, $text) {
    $r = $ws.Range($rangeAddr)
    $r.Merge() | Out-Null
    $r.Value2 = $text
    $r.Font.Bold = $true
    $r.Font.Name = "Arial"
    $r.Font.Size = 14
    $r.Interior.Color = 0xD9D9D9
    $r.HorizontalAlignment = -4108
}

# ---------- Sheet 1: Task List ----------
$ws1 = $wb.Worksheets.Item(1)
$ws1.Name = "Task List"

Style-Title $ws1 "A1:K1" "PROJECT TASK LIST"

$headers1 = @("Task ID","Task Name","Owner","Priority","Status","Start Date","Due Date","Est. Hours","Actual Hours (auto)","% Complete","Notes")
for ($c=1; $c -le $headers1.Count; $c++) {
    $ws1.Cells.Item(2,$c).Value2 = $headers1[$c-1]
}
Style-Header $ws1 "A2:K2"

# Example row
$ws1.Cells.Item(3,1).Value2 = "T001"
$ws1.Cells.Item(3,2).Value2 = "Design homepage mockup"
$ws1.Cells.Item(3,3).Value2 = "Tanishka"
$ws1.Cells.Item(3,4).Value2 = "High"
$ws1.Cells.Item(3,5).Value2 = "In Progress"
$ws1.Cells.Item(3,6).Value2 = "07/20/2026"
$ws1.Cells.Item(3,7).Value2 = "07/25/2026"
$ws1.Cells.Item(3,8).Value2 = 8
$ws1.Cells.Item(3,9).Formula = "=SUMIFS('Hourly Log'!`$F`$3:`$F`$212,'Hourly Log'!`$D`$3:`$D`$212,A3)"
$ws1.Cells.Item(3,10).Formula = "=IFERROR(I3/H3,0)"
$ws1.Cells.Item(3,11).Value2 = "Awaiting client feedback"
$exRow = $ws1.Range("A3:K3")
$exRow.Interior.Color = 0xF2EFEA
$exRow.Font.Italic = $true

# Blank template rows T002-T020 with formulas ready
for ($row=4; $row -le 22; $row++) {
    $tid = "T" + ("{0:D3}" -f ($row-2))
    $ws1.Cells.Item($row,1).Value2 = $tid
    $ws1.Cells.Item($row,9).Formula = "=SUMIFS('Hourly Log'!`$F`$3:`$F`$212,'Hourly Log'!`$D`$3:`$D`$212,A$row)"
    $ws1.Cells.Item($row,10).Formula = "=IFERROR(I$row/H$row,0)"
}

$ws1.Range("F3:G22").NumberFormat = "mm/dd/yyyy"
$ws1.Range("H3:I22").NumberFormat = "0.0"
$ws1.Range("J3:J22").NumberFormat = "0%"
$ws1.Range("A1:K22").Font.Name = "Arial"
$ws1.Range("A1:K22").Font.Size = 10
$ws1.Range("A3:K22").Borders.LineStyle = 1
$ws1.Range("A3:K22").Borders.Color = 0xD9D9D9

# Data validations
$dvStatus = $ws1.Range("E3:E22").Validation
$dvStatus.Delete()
$dvStatus.Add(3,1,1,"Not Started,In Progress,Done,Blocked") | Out-Null  # xlValidateList=3, xlValidAlertStop=1

$dvPriority = $ws1.Range("D3:D22").Validation
$dvPriority.Delete()
$dvPriority.Add(3,1,1,"High,Medium,Low") | Out-Null

$ws1.Columns.Item("A").ColumnWidth = 9
$ws1.Columns.Item("B").ColumnWidth = 30
$ws1.Columns.Item("C").ColumnWidth = 14
$ws1.Columns.Item("D").ColumnWidth = 10
$ws1.Columns.Item("E").ColumnWidth = 13
$ws1.Columns.Item("F").ColumnWidth = 12
$ws1.Columns.Item("G").ColumnWidth = 12
$ws1.Columns.Item("H").ColumnWidth = 11
$ws1.Columns.Item("I").ColumnWidth = 16
$ws1.Columns.Item("J").ColumnWidth = 11
$ws1.Columns.Item("K").ColumnWidth = 28
$ws1.Application.ActiveWindow.SplitRow = 2
$ws1.Application.ActiveWindow.FreezePanes = $true

# ---------- Sheet 2: Hourly Log ----------
$ws2 = $wb.Worksheets.Item(2)
$ws2.Name = "Hourly Log"

Style-Title $ws2 "A1:G1" "HOURLY LOG (10:30 AM - 6:00 PM)"

$headers2 = @("Date","Day","Time Slot","Task ID","Task Name (auto)","Hours","Notes")
for ($c=1; $c -le $headers2.Count; $c++) {
    $ws2.Cells.Item(2,$c).Value2 = $headers2[$c-1]
}
Style-Header $ws2 "A2:G2"

# Time slots: 10:30 -> 18:00 in 30-min increments (15 slots/day)
$slots = @()
$startMinutes = 10*60+30
for ($i=0; $i -lt 15; $i++) {
    $sMin = $startMinutes + ($i*30)
    $eMin = $sMin + 30
    $sH = [math]::Floor($sMin/60); $sM = $sMin % 60
    $eH = [math]::Floor($eMin/60); $eM = $eMin % 60
    $fmt = {
        param($h,$m)
        $ap = if ($h -ge 12) { "PM" } else { "AM" }
        $hh = $h % 12; if ($hh -eq 0) { $hh = 12 }
        return ("{0}:{1:D2} {2}" -f $hh,$m,$ap)
    }
    $slots += ("{0} - {1}" -f (& $fmt $sH $sM), (& $fmt $eH $eM))
}

# Example row
$ws2.Cells.Item(3,1).Value2 = "07/22/2026"
$ws2.Cells.Item(3,1).NumberFormat = "mm/dd/yyyy"
$ws2.Cells.Item(3,2).Formula = "=TEXT(A3,`"ddd`")"
$ws2.Cells.Item(3,3).Value2 = $slots[0]
$ws2.Cells.Item(3,4).Value2 = "T001"
$ws2.Cells.Item(3,5).Formula = "=IFERROR(INDEX('Task List'!`$B`$3:`$B`$22,MATCH(D3,'Task List'!`$A`$3:`$A`$22,0)),`"`")"
$ws2.Cells.Item(3,6).Value2 = 0.5
$ws2.Cells.Item(3,7).Value2 = "Started wireframe"
$exRow2 = $ws2.Range("A3:G3")
$exRow2.Interior.Color = 0xF2EFEA
$exRow2.Font.Italic = $true

# 14 days x 15 slots starting 07/22/2026, rows 4-213
$row = 4
$baseDate = Get-Date "2026-07-22"
for ($d=0; $d -lt 14; $d++) {
    $dateStr = $baseDate.AddDays($d).ToString("MM/dd/yyyy")
    for ($s=0; $s -lt 15; $s++) {
        $ws2.Cells.Item($row,1).Value2 = $dateStr
        $ws2.Cells.Item($row,1).NumberFormat = "mm/dd/yyyy"
        $ws2.Cells.Item($row,2).Formula = "=TEXT(A$row,`"ddd`")"
        $ws2.Cells.Item($row,3).Value2 = $slots[$s]
        $ws2.Cells.Item($row,5).Formula = "=IFERROR(INDEX('Task List'!`$B`$3:`$B`$22,MATCH(D$row,'Task List'!`$A`$3:`$A`$22,0)),`"`")"
        $ws2.Cells.Item($row,6).Value2 = 0.5
        $row++
    }
}

$ws2.Range("A1:G213").Font.Name = "Arial"
$ws2.Range("A1:G213").Font.Size = 10
$ws2.Range("A3:G213").Borders.LineStyle = 1
$ws2.Range("A3:G213").Borders.Color = 0xD9D9D9
$ws2.Range("F3:F213").NumberFormat = "0.0"

# Data validation: Task ID dropdown sourced from Task List
$dvTask = $ws2.Range("D3:D213").Validation
$dvTask.Delete()
$dvTask.Add(3,1,1,"='Task List'!`$A`$3:`$A`$22") | Out-Null

$ws2.Columns.Item("A").ColumnWidth = 12
$ws2.Columns.Item("B").ColumnWidth = 7
$ws2.Columns.Item("C").ColumnWidth = 22
$ws2.Columns.Item("D").ColumnWidth = 10
$ws2.Columns.Item("E").ColumnWidth = 28
$ws2.Columns.Item("F").ColumnWidth = 9
$ws2.Columns.Item("G").ColumnWidth = 30
$ws2.Application.ActiveWindow.SplitRow = 2
$ws2.Application.ActiveWindow.FreezePanes = $true

# ---------- Sheet 3: Summary ----------
$ws3 = $wb.Worksheets.Item(3)
$ws3.Name = "Summary"

Style-Title $ws3 "A1:G1" "PROJECT SUMMARY DASHBOARD"

$headers3 = @("Task ID","Task Name","Owner","Est. Hours","Actual Hours","Variance","Status")
for ($c=1; $c -le $headers3.Count; $c++) {
    $ws3.Cells.Item(2,$c).Value2 = $headers3[$c-1]
}
Style-Header $ws3 "A2:G2"

for ($i=0; $i -lt 20; $i++) {
    $srcRow = 3+$i
    $row = 3+$i
    $ws3.Cells.Item($row,1).Formula = "='Task List'!A$srcRow"
    $ws3.Cells.Item($row,2).Formula = "='Task List'!B$srcRow"
    $ws3.Cells.Item($row,3).Formula = "='Task List'!C$srcRow"
    $ws3.Cells.Item($row,4).Formula = "='Task List'!H$srcRow"
    $ws3.Cells.Item($row,5).Formula = "='Task List'!I$srcRow"
    $ws3.Cells.Item($row,6).Formula = "=D$row-E$row"
    $ws3.Cells.Item($row,7).Formula = "='Task List'!E$srcRow"
}

$totRow = 23
$ws3.Cells.Item($totRow,3).Value2 = "TOTAL"
$ws3.Cells.Item($totRow,3).Font.Bold = $true
$ws3.Cells.Item($totRow,4).Formula = "=SUM(D3:D22)"
$ws3.Cells.Item($totRow,5).Formula = "=SUM(E3:E22)"
$ws3.Cells.Item($totRow,6).Formula = "=D$totRow-E$totRow"
$ws3.Range("D$totRow`:F$totRow").Font.Bold = $true
$ws3.Range("A$totRow`:G$totRow").Borders.Item(8).LineStyle = 1  # xlEdgeTop

$ws3.Range("A1:G23").Font.Name = "Arial"
$ws3.Range("A1:G23").Font.Size = 10
$ws3.Range("A3:G22").Borders.LineStyle = 1
$ws3.Range("A3:G22").Borders.Color = 0xD9D9D9
$ws3.Range("D3:F23").NumberFormat = "0.0"

$ws3.Columns.Item("A").ColumnWidth = 9
$ws3.Columns.Item("B").ColumnWidth = 30
$ws3.Columns.Item("C").ColumnWidth = 14
$ws3.Columns.Item("D").ColumnWidth = 11
$ws3.Columns.Item("E").ColumnWidth = 12
$ws3.Columns.Item("F").ColumnWidth = 11
$ws3.Columns.Item("G").ColumnWidth = 13
$ws3.Application.ActiveWindow.SplitRow = 2
$ws3.Application.ActiveWindow.FreezePanes = $true

# Reorder: Task List, Hourly Log, Summary (already in that order); set active sheet
$ws1.Activate()
$ws1.Range("A1").Select() | Out-Null

$wb.SaveAs($outPath, 51)  # 51 = xlOpenXMLWorkbook (.xlsx)
$wb.Close($false)
$excel.Quit()

[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws1) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws2) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws3) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($wb) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
[System.GC]::Collect()
[System.GC]::WaitForPendingFinalizers()

Write-Output "DONE: $outPath"
