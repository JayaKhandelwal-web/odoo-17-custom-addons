$ErrorActionPreference = "Stop"
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
Start-Sleep -Milliseconds 500
$wb = $excel.Workbooks.Open("C:\Users\windows\Desktop\Claude\Project_Hourly_Report.xlsx", 0, $false)
Start-Sleep -Milliseconds 500
$cnt = $wb.Worksheets.Count
for ($i=1; $i -le $cnt; $i++) {
    $s = $wb.Worksheets.Item($i)
    Write-Output ("SheetName: [" + $s.Name + "]")
}
$wb.Close($false)
$excel.Quit()
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($wb) | Out-Null
[System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
