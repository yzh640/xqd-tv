$p = "E:\桌面\杂项\新起点电视台\网站\public\admin.html"
$s = [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8)

$tag = '<b class="nm">'' '
$before = '<b>'' '
$olds = @(
  '<b>'' + pWho(',
  '<b>'' + esc(person(pid).name)',
  '<b>'' + esc(p.name) + pTags('
)
foreach ($old in $olds) {
  $cnt = $s.Split($old).Count - 1
  $s = $s.Replace($old, $old.Replace('<b>'' ', '<b class="nm">'' '))
  "replaced $cnt  <-  $old"
}
[IO.File]::WriteAllText($p, $s, [Text.UTF8Encoding]::new($false))

$nmCnt = $s.Split('class="nm"').Count - 1
'recheck: nm-class count = ' + $nmCnt
