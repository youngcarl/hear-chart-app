# Requires desktop Excel and PowerPoint. Excel uses a native chart and PowerPoint
# exports a slide made from editable native rectangles, lines and text boxes.
param([ValidateSet("Excel","PowerPoint")][string]$Application)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dataDir = Join-Path $repo 'test-data\acceptance-nov28'
$charts = foreach ($name in @('manifest.json','confirmation.json')) {
    (Get-Content -LiteralPath (Join-Path $dataDir $name) -Raw -Encoding UTF8 | ConvertFrom-Json).charts
}

function Set-ChartStyle($chart, $spec) {
    $series = $chart.SeriesCollection(1)
    $chart.HasLegend = $false
    $chart.HasTitle = $true
    $chart.ChartTitle.Text = $spec.title
    $chart.ChartArea.Font.Name = $spec.font
    $chart.ChartArea.Font.Size = 11
    $chart.ChartTitle.Font.Size = 18
    $chart.Axes(2).HasMajorGridlines = $true
    $chart.Axes(1).TickLabels.Font.Size = $spec.pt
    $chart.Axes(1).TickLabelPosition = -4134
    $hex = $spec.color.TrimStart('#')
    $r = [Convert]::ToInt32($hex.Substring(0,2),16)
    $g = [Convert]::ToInt32($hex.Substring(2,2),16)
    $b = [Convert]::ToInt32($hex.Substring(4,2),16)
    $series.Format.Fill.Solid()
    $series.Format.Fill.ForeColor.RGB = $r + ($g * 256) + ($b * 65536)
    $series.HasDataLabels = $spec.layout -ne 'no-labels'
    if ($series.HasDataLabels) {
        $labels = $series.DataLabels()
        $labels.Position = 2
        $labels.Font.Name = $spec.font
        $labels.Font.Size = $spec.pt
        $labels.NumberFormat = 'General'
    }
    $chart.ChartGroups(1).GapWidth = 80
}

# Use text categories so zero-padded codes survive the Office axis formatter.
function Set-Data($chart,$sheet,$spec) {
    $n = $spec.axis.Count
    $last = $n+1
    $sheet.Cells.Clear() | Out-Null
    $sheet.Columns.Item(1).NumberFormat = '@'
    $sheet.Cells.Item(1,1).Value2 = 'Category'
    $sheet.Cells.Item(1,2).Value2 = 'Value'
    for ($i=0; $i -lt $n; $i++) {
        $sheet.Cells.Item(($i+2),1).Value2 = [string]$spec.axis[$i]
        $sheet.Cells.Item(($i+2),2).Value2 = [double]$spec.values[$i]
    }
    $chart.SetSourceData($sheet.Range("B1:B$last"))
    $chart.SeriesCollection(1).XValues = $sheet.Range("A2:A$last")
}

function Add-PptText($slide,[double]$x,[double]$y,[double]$w,[double]$h,$value,$spec,[double]$pt) {
    $txt=$slide.Shapes.AddTextbox(1,$x,$y,$w,$h)
    $txt.TextFrame.MarginLeft=0
    $txt.TextFrame.MarginRight=0
    $txt.TextFrame.MarginTop=0
    $txt.TextFrame.MarginBottom=0
    $txt.TextFrame.WordWrap=0
    $txt.TextFrame.AutoSize=0
    $txt.Width=$w; $txt.Height=$h
    $txt.TextFrame.TextRange.Text=[string]$value
    $txt.TextFrame.TextRange.Font.Name=$spec.font
    $txt.TextFrame.TextRange.Font.Size=$pt
    $txt.TextFrame.TextRange.Font.Color.RGB=0x242424
    $txt.TextFrame.TextRange.ParagraphFormat.Alignment=2
}

if ($Application -eq 'Excel') {
    $excel = New-Object -ComObject Excel.Application
    try {
        $excel.Visible=$false
        $excel.DisplayAlerts=$false
        foreach ($spec in $charts | Where-Object source -eq 'Excel') {
            $book=$excel.Workbooks.Add()
            try {
                $sheet=$book.Worksheets.Item(1)
                $shape=$sheet.Shapes.AddChart2(-1,51)
                $shape.Width=720
                $shape.Height=405
                $chart=$shape.Chart
                Set-Data $chart $sheet $spec
                Set-ChartStyle $chart $spec
                $dest=Join-Path $repo $spec.file
                if (!$chart.Export($dest,'PNG')) { throw "Chart.Export failed for $dest" }
                Write-Output $spec.id
            } finally { $book.Close($false) }
        }
    } finally { $excel.Quit() }
} else {
    $ppt = New-Object -ComObject PowerPoint.Application
    # PowerPoint can share an existing application instance; do not quit it.
    $presentation = $ppt.Presentations.Add(0)
    try {
        $presentation.PageSetup.SlideWidth=720
        $presentation.PageSetup.SlideHeight=405
        foreach ($spec in $charts | Where-Object source -eq 'PowerPoint') {
            $slide=$presentation.Slides.Add($presentation.Slides.Count+1,12)
            $upper=($spec.values | Measure-Object -Maximum).Maximum * 1.2
            $lower=[Math]::Min(0,($spec.values | Measure-Object -Minimum).Minimum * 1.35)
            $plotTop=62; $plotBottom=340; $step=610/$spec.values.Count; $barWidth=$step*.52
            $scale=($plotBottom-$plotTop)/($upper-$lower)
            $baseline=$plotBottom+$lower*$scale
            Add-PptText $slide 18 12 684 32 $spec.title $spec 22
            for ($grid=0;$grid -le 4;$grid++) {
                $gy=$plotTop+($plotBottom-$plotTop)*$grid/4
                $line=$slide.Shapes.AddLine(55,$gy,665,$gy)
                $line.Line.ForeColor.RGB=0xe7e7e7
                $line.Line.Weight=.6
            }
            $hex=$spec.color.TrimStart('#')
            $fill=[Convert]::ToInt32($hex.Substring(0,2),16) + 256*[Convert]::ToInt32($hex.Substring(2,2),16) + 65536*[Convert]::ToInt32($hex.Substring(4,2),16)
            for ($i=0;$i -lt $spec.values.Count;$i++) {
                $v=[double]$spec.values[$i]
                $cx=55+$step*($i+.5)
                $h=[Math]::Abs($v)*$scale
                $top=if ($v -lt 0) { $baseline+1 } else { $baseline-$h }
                $rect=$slide.Shapes.AddShape(1,($cx-$barWidth/2),$top,$barWidth,$h)
                $rect.Fill.Solid()
                $rect.Fill.ForeColor.RGB=$fill
                $rect.Line.Visible=0
                if ($spec.layout -ne 'no-labels') {
                    $ty=if ($v -lt 0) { $top+$h+1 } else { $top-$spec.pt*1.6-1 }
                    Add-PptText $slide ($cx-$step/2) $ty $step ($spec.pt*1.6) $v $spec $spec.pt
                }
                Add-PptText $slide ($cx-$step/2) 344 $step 26 $spec.axis[$i] $spec $spec.pt
            }
            $slide.Export((Join-Path $repo $spec.file),'PNG',960,540)
            Write-Output $spec.id
        }
    } finally { $presentation.Saved=-1; $presentation.Close() }
}
