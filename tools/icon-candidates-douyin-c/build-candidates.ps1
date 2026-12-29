# 生成「刷停 · 抖音配色 C（字母）」图标候选
# 仅用于候选评审：输出到 tools/icon-candidates-douyin-c/out，不修改 extension / dist。
# 设计原则：只用青 / 玫红 / 深色配色 + 通用字母 C，不使用抖音音符标志、官方图标轮廓或字标。
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot 'out'
$sizeDir = Join-Path $outDir 'sizes'
$masterDir = Join-Path $outDir 'master'
New-Item -ItemType Directory -Force -Path $sizeDir, $masterDir | Out-Null

$Cyan = [System.Drawing.Color]::FromArgb(255, 37, 244, 238)      # 抖音青
$Pink = [System.Drawing.Color]::FromArgb(255, 254, 44, 85)       # 抖音玫红
$White = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
$Dark = [System.Drawing.Color]::FromArgb(255, 11, 12, 16)
$DarkTop = [System.Drawing.Color]::FromArgb(255, 24, 26, 34)
$DarkBottom = [System.Drawing.Color]::FromArgb(255, 7, 8, 11)
$LightTop = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
$LightBottom = [System.Drawing.Color]::FromArgb(255, 236, 239, 244)
$TealTop = [System.Drawing.Color]::FromArgb(255, 16, 68, 66)
$TealBottom = [System.Drawing.Color]::FromArgb(255, 5, 30, 29)
$Ink = [System.Drawing.Color]::FromArgb(255, 14, 17, 22)
$CyanDeep = [System.Drawing.Color]::FromArgb(255, 0, 198, 192)
$Transparent = [System.Drawing.Color]::FromArgb(0, 0, 0, 0)

$Candidates = @(
  @{ Id='A1'; Group='A'; Name='青主玫红影'; Desc='圆环 C · 青色主笔 + 玫红投影'; Kind='round'; Style='arc-cyan-pink' },
  @{ Id='A2'; Group='A'; Name='白主双色影'; Desc='圆环 C · 白主笔 + 青/玫红错位影'; Kind='round'; Style='arc-white-chroma' },
  @{ Id='A3'; Group='A'; Name='青红对开'; Desc='圆环 C · 上青下玫红分段'; Kind='round'; Style='arc-split' },
  @{ Id='B1'; Group='B'; Name='白字双色影'; Desc='粗体字母 C · 白主字 + 青/玫红错位影'; Kind='round'; Style='letter-white-chroma' },
  @{ Id='B2'; Group='B'; Name='青字玫红影'; Desc='粗体字母 C · 青主字 + 玫红投影'; Kind='round'; Style='letter-cyan-pink' },
  @{ Id='B3'; Group='B'; Name='双色渐变字'; Desc='粗体字母 C · 青→玫红渐变'; Kind='round'; Style='letter-gradient' },
  @{ Id='C1'; Group='C'; Name='浅底黑字双影'; Desc='浅色底 · 深色字母 C + 青/玫红错位影'; Kind='round'; Style='light-letter-dark-chroma' },
  @{ Id='C2'; Group='C'; Name='浅底玫红字'; Desc='浅色底 · 玫红字母 C + 青色投影'; Kind='round'; Style='light-letter-pink' },
  @{ Id='C3'; Group='C'; Name='浅底渐变字'; Desc='浅色底 · 深青→玫红渐变字母 C'; Kind='round'; Style='light-letter-gradient' },
  @{ Id='D1'; Group='D'; Name='圆形渐变环 C'; Desc='圆形徽章 · 青→玫红渐变圆环 C'; Kind='circle'; Style='circle-arc-gradient' },
  @{ Id='D2'; Group='D'; Name='圆形白字双影'; Desc='圆形徽章 · 白字母 C + 青/玫红错位影'; Kind='circle'; Style='circle-letter-white-chroma' },
  @{ Id='D3'; Group='D'; Name='深青底渐变字'; Desc='深青底 · 青→玫红渐变字母 C'; Kind='round'; Style='teal-letter-gradient' }
)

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

function New-TilePath([single]$S, [string]$kind) {
  $pad = [single]($S * 0.045)
  if ($kind -eq 'circle') {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse($pad, $pad, $S - 2 * $pad, $S - 2 * $pad)
    return $path
  }
  return (New-RoundedPath $pad $pad ($S - 2 * $pad) ($S - 2 * $pad) ([single]($S * 0.27)))
}

function Fill-Tile($g, [single]$S, [string]$kind, $topColor, $bottomColor) {
  $path = New-TilePath $S $kind
  $rect = New-Object System.Drawing.RectangleF(0, 0, $S, $S)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $topColor, $bottomColor, [single]90)
  $g.FillPath($brush, $path)
  # 极细内描边，避免深色图标在深色工具栏上糊成一片
  $strokeColor = [System.Drawing.Color]::FromArgb(30, 255, 255, 255)
  $pen = New-Object System.Drawing.Pen($strokeColor, [single]([Math]::Max(1, $S * 0.006)))
  $g.DrawPath($pen, $path)
  $pen.Dispose(); $brush.Dispose(); $path.Dispose()
}

function Draw-ArcC($g, [single]$S, [single]$cx, [single]$cy, [single]$r, [single]$th,
                   [single]$startDeg, [single]$sweepDeg, $colorOrBrush, [single]$ox = 0, [single]$oy = 0) {
  $rect = New-Object System.Drawing.RectangleF(($cx - $r + $ox), ($cy - $r + $oy), ($r * 2), ($r * 2))
  if ($colorOrBrush -is [System.Drawing.Brush]) {
    $pen = New-Object System.Drawing.Pen($colorOrBrush, $th)
  } else {
    $pen = New-Object System.Drawing.Pen($colorOrBrush, $th)
  }
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawArc($pen, $rect, $startDeg, $sweepDeg)
  $pen.Dispose()
}

function New-CGradientBrush($bounds, $c1, $c2, [single]$angle) {
  $rect = New-Object System.Drawing.RectangleF(($bounds.X - 2), ($bounds.Y - 2), ($bounds.Width + 4), ($bounds.Height + 4))
  return (New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, $angle))
}

function Draw-ArcGradient($g, [single]$S, [single]$cx, [single]$cy, [single]$r, [single]$th,
                          [single]$startDeg, [single]$sweepDeg, $c1, $c2) {
  $bounds = New-Object System.Drawing.RectangleF(($cx - $r), ($cy - $r), ($r * 2), ($r * 2))
  $brush = New-CGradientBrush $bounds $c1 $c2 35
  Draw-ArcC $g $S $cx $cy $r $th $startDeg $sweepDeg $brush 0 0
  $brush.Dispose()
}

function New-LetterCPath([single]$S, [single]$cx, [single]$cy, [single]$heightRatio) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $family = [System.Drawing.FontFamily]::new('Montserrat Black')
  $fmt = [System.Drawing.StringFormat]::GenericTypographic
  $path.AddString('C', $family, 0, [single]200, (New-Object System.Drawing.PointF(0, 0)), $fmt)
  $b = $path.GetBounds()
  $scale = [single](($S * $heightRatio) / $b.Height)
  $tx = [single]($cx - ($b.X + $b.Width / 2) * $scale)
  $ty = [single]($cy - ($b.Y + $b.Height / 2) * $scale)
  $m = [System.Drawing.Drawing2D.Matrix]::new($scale, 0, 0, $scale, $tx, $ty)
  $path.Transform($m)
  $m.Dispose(); $family.Dispose()
  return $path
}

function Fill-LetterC($g, [single]$S, [single]$cx, [single]$cy, [single]$heightRatio, $fill) {
  $path = New-LetterCPath $S $cx $cy $heightRatio
  if ($fill -is [System.Drawing.Brush]) {
    $g.FillPath($fill, $path)
  } else {
    $brush = New-Object System.Drawing.SolidBrush($fill)
    $g.FillPath($brush, $path)
    $brush.Dispose()
  }
  $path.Dispose()
}

function Draw-LetterCGradient($g, [single]$S, [single]$cx, [single]$cy, [single]$heightRatio, $c1, $c2) {
  $path = New-LetterCPath $S $cx $cy $heightRatio
  $bounds = $path.GetBounds()
  $brush = New-CGradientBrush $bounds $c1 $c2 35
  $g.FillPath($brush, $path)
  $brush.Dispose(); $path.Dispose()
}

function Draw-Style($g, [single]$S, [string]$style) {
  $cx = $S * 0.5
  $cy = $S * 0.5

  switch ($style) {
    'arc-cyan-pink' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 276 $Pink ($S * 0.055) ($S * 0.045)
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 276 $Cyan 0 0
    }
    'arc-white-chroma' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 276 $Cyan (-$S * 0.034) 0
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 276 $Pink ($S * 0.034) 0
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 276 $White 0 0
    }
    'arc-split' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      # 上弧：左侧 180° → 经过顶部 → 右上 318°；下弧：右下 42° → 底部 → 左侧 180°
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 42 138 $Pink 0 0
      Draw-ArcC $g $S $cx $cy ($S * 0.27) ($S * 0.15) 180 138 $Cyan 0 0
    }
    'letter-white-chroma' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      $h = 0.64
      Fill-LetterC $g $S ($cx - $S * 0.034) $cy $h $Cyan
      Fill-LetterC $g $S ($cx + $S * 0.034) $cy $h $Pink
      Fill-LetterC $g $S $cx $cy $h $White
    }
    'letter-cyan-pink' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      $h = 0.64
      Fill-LetterC $g $S ($cx + $S * 0.06) ($cy + $S * 0.045) $h $Pink
      Fill-LetterC $g $S $cx $cy $h $Cyan
    }
    'letter-gradient' {
      Fill-Tile $g $S 'round' $DarkTop $DarkBottom
      Draw-LetterCGradient $g $S $cx $cy 0.64 $Cyan $Pink
    }
    'light-letter-dark-chroma' {
      Fill-Tile $g $S 'round' $LightTop $LightBottom
      $h = 0.64
      Fill-LetterC $g $S ($cx - $S * 0.032) $cy $h $Cyan
      Fill-LetterC $g $S ($cx + $S * 0.032) $cy $h $Pink
      Fill-LetterC $g $S $cx $cy $h $Ink
    }
    'light-letter-pink' {
      Fill-Tile $g $S 'round' $LightTop $LightBottom
      $h = 0.64
      Fill-LetterC $g $S ($cx + $S * 0.055) ($cy + $S * 0.045) $h $Cyan
      Fill-LetterC $g $S $cx $cy $h $Pink
    }
    'light-letter-gradient' {
      Fill-Tile $g $S 'round' $LightTop $LightBottom
      Draw-LetterCGradient $g $S $cx $cy 0.64 $CyanDeep $Pink
    }
    'circle-arc-gradient' {
      Fill-Tile $g $S 'circle' $DarkTop $DarkBottom
      Draw-ArcGradient $g $S $cx $cy ($S * 0.275) ($S * 0.15) 42 276 $Cyan $Pink
    }
    'circle-letter-white-chroma' {
      Fill-Tile $g $S 'circle' $DarkTop $DarkBottom
      $h = 0.62
      Fill-LetterC $g $S ($cx - $S * 0.032) $cy $h $Cyan
      Fill-LetterC $g $S ($cx + $S * 0.032) $cy $h $Pink
      Fill-LetterC $g $S $cx $cy $h $White
    }
    'teal-letter-gradient' {
      Fill-Tile $g $S 'round' $TealTop $TealBottom
      Draw-LetterCGradient $g $S $cx $cy 0.64 $Cyan $Pink
    }
    default { throw "unknown style: $style" }
  }
}

function Render-IconPng([int]$targetSize, [string]$style, [string]$dest) {
  $factor = if ($targetSize -le 64) { 4 } else { 2 }
  $S = [single]($targetSize * $factor)
  $bmp = New-Object System.Drawing.Bitmap(($targetSize * $factor), ($targetSize * $factor), [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear($Transparent)
  Draw-Style $g $S $style
  $g.Dispose()

  if ($factor -eq 1) {
    $bmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    return
  }
  $outBmp = New-Object System.Drawing.Bitmap($targetSize, $targetSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g2 = [System.Drawing.Graphics]::FromImage($outBmp)
  $g2.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g2.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $attr = New-Object System.Drawing.Imaging.ImageAttributes
  $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  $destRect = New-Object System.Drawing.Rectangle(0, 0, $targetSize, $targetSize)
  $g2.DrawImage($bmp, $destRect, 0, 0, $bmp.Width, $bmp.Height, [System.Drawing.GraphicsUnit]::Pixel, $attr)
  $g2.Dispose()
  $outBmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
  $attr.Dispose(); $outBmp.Dispose(); $bmp.Dispose()
}

function Load-Font([string]$name, [single]$size, [bool]$bold = $false, [bool]$regular = $false) {
  $style = [System.Drawing.FontStyle]::Regular
  if ($bold) { $style = [System.Drawing.FontStyle]::Bold }
  try { return (New-Object System.Drawing.Font($name, $size, $style, [System.Drawing.GraphicsUnit]::Pixel)) }
  catch { return (New-Object System.Drawing.Font('Segoe UI', $size, $style, [System.Drawing.GraphicsUnit]::Pixel)) }
}

# 1) 渲染每个候选的多尺寸 PNG
foreach ($c in $Candidates) {
  $dir = Join-Path $sizeDir $c.Id
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Render-IconPng 512 $c.Style (Join-Path $masterDir ($c.Id + '.png'))
  foreach ($sz in 128, 64, 48, 32, 16) {
    Render-IconPng $sz $c.Style (Join-Path $dir ("icon{0}.png" -f $sz))
  }
  Write-Output ("rendered {0} {1}" -f $c.Id, $c.Name)
}

# 2) 总览图：4 组 × 3 款
$W = 1180; $H = 1010
$bmp = New-Object System.Drawing.Bitmap($W, $H, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::FromArgb(255, 243, 245, 248))

$titleFont = Load-Font 'Microsoft YaHei' 28 $true
$subFont = Load-Font 'Microsoft YaHei' 14 $false
$groupFont = Load-Font 'Microsoft YaHei' 17 $true
$groupSubFont = Load-Font 'Microsoft YaHei' 13 $false
$nameFont = Load-Font 'Microsoft YaHei' 16 $true
$descFont = Load-Font 'Microsoft YaHei' 11 $false
$inkBrush = New-Object System.Drawing.SolidBrush($Ink)
$grayBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 92, 98, 110))
$g.DrawString('刷停 · 抖音配色 C 图标候选', $titleFont, $inkBrush, [single]40, [single]26)
$g.DrawString('4 组方向 × 3 款 · 仅采用青 / 玫红 / 深色配色与通用字母 C，不使用音符标志或官方图形轮廓', $subFont, $grayBrush, [single]40, [single]68)

$groups = @(
  @{ Key='A'; Name='A 组 · 圆环 C'; Sub='几何圆环笔画，简洁硬朗' },
  @{ Key='B'; Group='B'; Name='B 组 · 粗体字母 C'; Sub='Montserrat Black 字母 C' },
  @{ Key='C'; Name='C 组 · 浅色底 C'; Sub='浅色卡片，适合浅色界面' },
  @{ Key='D'; Name='D 组 · 圆形 / 深青'; Sub='圆形徽章与深青底变体' }
)
$rowTop = 108
$rowH = 218
$leftX = 30
$cardStartX = 238
$cardW = 292
$cardH = 196
$gapX = 10

foreach ($grp in $groups) {
  $rowY = $rowTop + (([int]$grp.Key[0]) - [int][char]'A') * $rowH
  $g.DrawString($grp.Name, $groupFont, $inkBrush, [single]$leftX, [single]($rowY + 46))
  $g.DrawString($grp.Sub, $groupSubFont, $grayBrush, [single]$leftX, [single]($rowY + 78))

  $items = $Candidates | Where-Object { $_.Group -eq $grp.Key }
  $idx = 0
  foreach ($c in $items) {
    $x = $cardStartX + $idx * ($cardW + $gapX)
    $y = $rowY
    $cardPath = New-RoundedPath $x $y $cardW $cardH 16
    $cardBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $g.FillPath($cardBrush, $cardPath)
    $cardPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 228, 232, 238), 1)
    $g.DrawPath($cardPen, $cardPath)
    $cardPen.Dispose(); $cardBrush.Dispose(); $cardPath.Dispose()

    $iconPath = Join-Path (Join-Path $sizeDir $c.Id) 'icon128.png'
    $img = [System.Drawing.Image]::FromFile($iconPath)
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle(($x + ($cardW - 112) / 2), ($y + 12), 112, 112)))
    $img.Dispose()

    $g.DrawString(($c.Id + '  ' + $c.Name), $nameFont, $inkBrush, [single]($x + 16), [single]($y + 132))
    $g.DrawString($c.Desc, $descFont, $grayBrush, [single]($x + 16), [single]($y + 160))
    $idx += 1
  }
}
$overview = Join-Path $outDir 'overview.png'
$bmp.Save($overview, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "overview -> $overview"

# 3) 分组对比图：浅底 / 深底 × 128/64/48/32/16
$gw = 1180; $gh = 520
foreach ($grpKey in 'A','B','C','D') {
  $items = $Candidates | Where-Object { $_.Group -eq $grpKey }
  $gb = New-Object System.Drawing.Bitmap($gw, $gh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gg = [System.Drawing.Graphics]::FromImage($gb)
  $gg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $gg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gg.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $gg.Clear([System.Drawing.Color]::FromArgb(255, 243, 245, 248))

  $gt = Load-Font 'Microsoft YaHei' 22 $true
  $gs = Load-Font 'Microsoft YaHei' 12 $false
  $gf = Load-Font 'Microsoft YaHei' 15 $true
  $tiny = Load-Font 'Segoe UI' 10 $false
  $bInk = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 31, 35, 43))
  $bGray = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 105, 112, 124))
  $gname = ($groups | Where-Object { $_.Key -eq $grpKey }).Name
  $gg.DrawString(($gname + ' · 多尺寸实测预览'), $gt, $bInk, [single]30, [single]18)
  $gg.DrawString('上排：1024 缩放 128px 主图；下方分别为浅底 / 深底上的 64 · 48 · 32 · 16px 实际尺寸', $gs, $bGray, [single]30, [single]50)

  $colW = 370
  $colStart = 26
  $ci = 0
  foreach ($c in $items) {
    $x0 = $colStart + $ci * $colW
    $gg.DrawString(($c.Id + '  ' + $c.Name), $gf, $bInk, [single]($x0 + 8), [single]78)
    $gg.DrawString($c.Desc, $gs, $bGray, [single]($x0 + 8), [single]102)
    $img = [System.Drawing.Image]::FromFile((Join-Path (Join-Path $sizeDir $c.Id) 'icon128.png'))
    $gg.DrawImage($img, (New-Object System.Drawing.Rectangle(($x0 + 8), 126, 128, 128)))
    $img.Dispose()

    # 浅底条
    $lightRect = New-Object System.Drawing.RectangleF(($x0 + 8), 274, 340, 98)
    $lb = New-Object System.Drawing.Drawing2D.LinearGradientBrush($lightRect, [System.Drawing.Color]::FromArgb(255, 255, 255, 255), [System.Drawing.Color]::FromArgb(255, 235, 238, 244), [single]90)
    $gg.FillRectangle($lb, $lightRect); $lb.Dispose()
    $gg.DrawRectangle((New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 221, 226, 233), 1)), $lightRect.X, $lightRect.Y, $lightRect.Width, $lightRect.Height)

    # 深底条
    $darkRect = New-Object System.Drawing.RectangleF(($x0 + 8), 388, 340, 98)
    $db = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 27, 29, 36))
    $gg.FillRectangle($db, $darkRect); $db.Dispose()

    $sizes = @(64, 48, 32, 16)
    $sx = $x0 + 24
    foreach ($sz in $sizes) {
      $simg = [System.Drawing.Image]::FromFile((Join-Path (Join-Path $sizeDir $c.Id) ("icon{0}.png" -f $sz)))
      $syLight = [single](274 + (98 - $sz) / 2 - 8)
      $gg.DrawImage($simg, (New-Object System.Drawing.Rectangle($sx, $syLight, $sz, $sz)))
      $syDark = [single](388 + (98 - $sz) / 2 - 8)
      $gg.DrawImage($simg, (New-Object System.Drawing.Rectangle($sx, $syDark, $sz, $sz)))
      $simg.Dispose()
      $gg.DrawString([string]$sz, $tiny, $bGray, [single]$sx, [single]348)
      $sx += $sz + 22
    }
    $ci += 1
  }
  $gp = Join-Path $outDir ("group-{0}.png" -f $grpKey)
  $gb.Save($gp, [System.Drawing.Imaging.ImageFormat]::Png)
  $gg.Dispose(); $gb.Dispose()
  Write-Output "group $grpKey -> $gp"
}