# 生成「刷停」扩展图标：16 / 32 / 48 / 128 PNG
# 方案 B1（T/t 候选）「白字双色影」：深色圆角方块 + 白色粗体小写字母 t + 青色/玫红错位影
# 仅使用青 / 玫红 / 深色配色与通用字母 t（Montserrat Black，SIL OFL），不使用抖音音符标志或官方图形。
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\extension\icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$Cyan = [System.Drawing.Color]::FromArgb(255, 37, 244, 238)
$Pink = [System.Drawing.Color]::FromArgb(255, 254, 44, 85)
$White = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
$DarkTop = [System.Drawing.Color]::FromArgb(255, 24, 26, 34)
$DarkBottom = [System.Drawing.Color]::FromArgb(255, 7, 8, 11)
$Transparent = [System.Drawing.Color]::FromArgb(0, 0, 0, 0)

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-LetterPath([single]$S, [single]$cx, [single]$cy, [single]$heightRatio, [string]$letter) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $fontName = 'Montserrat Black'
  if (-not ([System.Drawing.FontFamily]::Families | Where-Object { $_.Name -eq $fontName })) {
    $fontName = 'Arial Black'
  }
  $family = [System.Drawing.FontFamily]::new($fontName)
  $fmt = [System.Drawing.StringFormat]::GenericTypographic
  $path.AddString($letter, $family, 0, [single]200, (New-Object System.Drawing.PointF(0, 0)), $fmt)
  $b = $path.GetBounds()
  $scale = [single](($S * $heightRatio) / $b.Height)
  $tx = [single]($cx - ($b.X + $b.Width / 2) * $scale)
  $ty = [single]($cy - ($b.Y + $b.Height / 2) * $scale)
  $m = [System.Drawing.Drawing2D.Matrix]::new($scale, 0, 0, $scale, $tx, $ty)
  $path.Transform($m)
  $m.Dispose(); $family.Dispose()
  return $path
}

function Fill-Letter($g, [single]$S, [single]$cx, [single]$cy, [single]$heightRatio, [string]$letter, $color) {
  $path = New-LetterPath $S $cx $cy $heightRatio $letter
  $brush = New-Object System.Drawing.SolidBrush($color)
  $g.FillPath($brush, $path)
  $brush.Dispose(); $path.Dispose()
}

function Draw-Icon($g, [single]$S) {
  $cx = $S * 0.5
  $cy = $S * 0.5

  # 深色圆角方块底
  $pad = [single]($S * 0.045)
  $tile = New-RoundedPath $pad $pad ($S - 2 * $pad) ($S - 2 * $pad) ([single]($S * 0.27))
  $rect = New-Object System.Drawing.RectangleF(0, 0, $S, $S)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $DarkTop, $DarkBottom, [single]90)
  $g.FillPath($bgBrush, $tile)
  $stroke = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(30, 255, 255, 255), [single]([Math]::Max(1, $S * 0.006)))
  $g.DrawPath($stroke, $tile)
  $stroke.Dispose(); $bgBrush.Dispose(); $tile.Dispose()

  # 白字双色影：青色左影 + 玫红右影 + 白色主字（小写 t）
  $h = 0.65
  Fill-Letter $g $S ($cx - $S * 0.032) $cy $h 't' $Cyan
  Fill-Letter $g $S ($cx + $S * 0.032) $cy $h 't' $Pink
  Fill-Letter $g $S $cx $cy $h 't' $White
}

foreach ($size in 16, 32, 48, 128) {
  $factor = if ($size -le 64) { 4 } else { 2 }
  $big = $size * $factor
  $S = [single]$big
  $bmp = New-Object System.Drawing.Bitmap($big, $big, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear($Transparent)
  Draw-Icon $g $S
  $g.Dispose()

  $outBmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g2 = [System.Drawing.Graphics]::FromImage($outBmp)
  $g2.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g2.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $attr = New-Object System.Drawing.Imaging.ImageAttributes
  $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  $destRect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
  $g2.DrawImage($bmp, $destRect, 0, 0, $bmp.Width, $bmp.Height, [System.Drawing.GraphicsUnit]::Pixel, $attr)
  $g2.Dispose()

  $outFile = Join-Path $outDir ("icon{0}.png" -f $size)
  $outBmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)

  $attr.Dispose(); $outBmp.Dispose(); $bmp.Dispose()
  Write-Output ("icon{0}.png -> {1} bytes" -f $size, (Get-Item -LiteralPath $outFile).Length)
}