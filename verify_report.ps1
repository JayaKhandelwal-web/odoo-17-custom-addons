$ErrorActionPreference = "Stop"
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$excel.AskToUpdateLinks = $false
$wb = $excel.Workbooks.Open("C:\Users\windows\Desktop\Claude\Project_Hourly_Report.xlsx", 0, $false)
$ws1 = $wb.Worksheets.Item("Task List")
$ws2 = $wb.Worksheets.Item("Hourly Log")
$ws3 = $wb.Worksheets.Item("Summary")
Write-Output "Sheets: $($wb.Worksheets.Count)"
Write-Output "TaskList I3 (Actual Hours formula result): $($ws1.Cells.Item(3,9).Value2)"
Write-Output "TaskList J3 (% Complete): $($ws1.Cells.Item(3,10).Value2)"
Write-Output "HourlyLog B3 (Day): $($ws2.Cells.Item(3,2).Value2)"
Write-Output "HourlyLog E3 (Task Name lookup): $($ws2.Cells.Item(3,5).Value2)"
Write-Output "HourlyLog E4 (Task Name lookup, blank ID): '$($ws2.Cells.Item(4,5).Value2)'"
Write-Output "Summary B3 (Task Name): $($ws3.Cells.Item(3,2).Value2)"
Write-Output "Summary D23 (Total Est): $($ws3.Cells.Item(23,4).Value2)"
Write-Output "Summary E23 (Total Actual): $($ws3.Cells.Item(23,5).Value2)"
Write-Output "Last hourly row date (row213): $($ws2.Cells.Item(213,1).Value2)  slot: $($ws2.Cells.Item(213,3).Value2)"
$wb.Close($false)
$excel.Quit()
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws1) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws2) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($ws3) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($wb) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
Write-Output "VERIFY_DONE"
