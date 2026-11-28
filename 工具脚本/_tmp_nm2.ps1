$p = "E:\桌面\杂项\新起点电视台\网站\public\admin.html"
$s = [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8)

$pairs = @(
  @("<div class=`"proj-h`"><b>' + esc(p.name)", "<div class=`"proj-h`"><b class=`"nm`">' + esc(p.name)"),
  @("<div class=`"poll-comment`"><b>' + pName(id)", "<div class=`"poll-comment`"><b class=`"nm`">' + pName(id)"),
  @('当前值班人：<b>${pWho(s.personId)}</b>', '当前值班人：<b class="nm">${pWho(s.personId)}</b>'),
  @("<b>项目 ' + (i + 1) + '　' + esc(p.name) + '</b>", "<b>项目 ' + (i + 1) + '　</b><b class=`"nm`">' + esc(p.name) + '</b>")
)

foreach ($pr in $pairs) {
  $old = $pr[0]; $new = $pr[1]
  $cnt = $s.Split($old).Count - 1
  $s = $s.Replace($old, $new)
  "replaced $cnt  <-  $old"
}
[IO.File]::WriteAllText($p, $s, [Text.UTF8Encoding]::new($false))
'recheck nm count = ' + ($s.Split('class="nm"').Count - 1)
