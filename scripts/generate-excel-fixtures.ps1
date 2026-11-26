# Generates the Excel-based benchmark charts with the locally installed Excel.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-excel-fixtures.ps1
param(
  [string]$OutDir = (Join-Path $PSScriptRoot '..\test-data\charts')
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false

function New-ColumnChart {
  param(
    [string]$Name,
    [string[]]$Years,
    [double[]]$Values,
    [string]$ChartTitle,
    [double]$Width,
    [double]$Height,
    [double]$LabelFont,
    [double]$GapWidth,
    [double]$MajorUnit
  )
  $book = $excel.Workbooks.Add()
  try {
    $sheet = $book.Worksheets.Item(1)
    $sheet.Columns.Item(1).NumberFormat = '@'
    $sheet.Cells.Item(1, 1).Value2 = 'Year'
    $sheet.Cells.Item(1, 2).Value2 = 'Value'
    $rowCount = $Years.Count + 1
    for ($i = 0; $i -lt $Years.Count; $i++) {
      $sheet.Cells.Item(($i + 2), 1).Value2 = [string]$Years[$i]
      $sheet.Cells.Item(($i + 2), 2).Value2 = [double]$Values[$i]
    }
    $shape = $sheet.Shapes.AddChart2(-1, 51)
    $shape.Width = $Width
    $shape.Height = $Height
    $chart = $shape.Chart
    # One series from column B only; year cells are text so they become categories.
    $chart.SetSourceData($sheet.Range("B1:B$rowCount"))
    $series = $chart.SeriesCollection(1)
    $series.XValues = $sheet.Range("A2:A$rowCount")
    $chart.HasLegend = $false
    $chart.HasTitle = $true
    $chart.ChartTitle.Text = $ChartTitle
    $chart.ChartArea.Font.Name = 'Calibri'
    $chart.ChartArea.Font.Size = 12
    $series.HasDataLabels = $true
    $labels = $series.DataLabels()
    $labels.Position = 2
    $labels.Font.Size = $LabelFont
    $labels.NumberFormat = 'General'
    $chart.Axes(2).HasMajorGridlines = $true
    if ($MajorUnit -gt 0) { $chart.Axes(2).MajorUnit = $MajorUnit }
    $chart.ChartGroups(1).GapWidth = $GapWidth
    $path = Join-Path $OutDir ($Name + '.png')
    $chart.Export($path, 'PNG') | Out-Null
    Write-Output "wrote $path"
  } finally {
    $book.Close($false)
  }
}

try {
  # Dev template A: default Excel column chart, 5 bars, mixed integers and decimals.
  New-ColumnChart -Name 'excel-dev-a' -Years @('2016', '2017', '2018', '2019', '2020') `
    -Values @(12, 27.5, 34, 19.25, 41) -ChartTitle 'Output by year' `
    -Width 900 -Height 520 -LabelFont 12 -GapWidth 90 -MajorUnit 10

  # Dev template C: 10 dense bars with small labels, gridlines every 5.
  New-ColumnChart -Name 'excel-dev-c-dense' -Years @('2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021') `
    -Values @(14, 19.5, 26, 21.25, 30, 35.5, 32, 41.25, 46.5, 43) -ChartTitle 'Monthly totals' `
    -Width 1040 -Height 560 -LabelFont 9 -GapWidth 80 -MajorUnit 5

  # Held-out template B: 6 bars, wider bars, different values and label size.
  New-ColumnChart -Name 'excel-held-b' -Years @('2018', '2019', '2020', '2021', '2022', '2023') `
    -Values @(46.5, 52, 61.25, 38, 44.75, 70) -ChartTitle 'Water use' `
    -Width 960 -Height 540 -LabelFont 11 -GapWidth 60 -MajorUnit 10
} finally {
  $excel.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
  [GC]::Collect()
}
Write-Output 'done'