$ErrorActionPreference='Stop'
$qa=Join-Path $PSScriptRoot '.qa\excel'
$isolated=Join-Path $qa ("reader-"+[guid]::NewGuid())
New-Item -ItemType Directory -Path $isolated -Force | Out-Null
$env:TEMP=$isolated
$env:TMP=$isolated
$env:TMPDIR=$isolated
$xlsx=Join-Path $isolated 'synthetic.xlsx'
$excel=$null
$book=$null
try{
@'
const {openTestRegister}=require('./test-register.cjs'),{execute}=require('./excel-worker.cjs'),path=require('path');
const dir=process.env.TEMP;
const store=openTestRegister(dir);
store.change('edit',{id:'AG-108',name:'=1+1',photo:'local',joined:store.view().ms.find(m=>m.id==='AG-108').joined,phone:'',address:'',notes:'@SUM(1,1)'});
store.db.close();
execute({task:'export',file:path.join(dir,'synthetic.xlsx'),source:path.join(dir,'fitness.sqlite')});
'@ | node
if ($LASTEXITCODE) {throw 'Could not create the synthetic workbook'}
$excel=New-Object -ComObject Excel.Application
$excel.Visible=$false
$excel.DisplayAlerts=$false
$excel.EnableEvents=$false
$excel.AutomationSecurity=3
$book=$excel.Workbooks.Open($xlsx,0,$true)
if(!$book.ReadOnly -or $book.Worksheets.Count -ne 14){throw 'Workbook or tab count'}
$sheet=$book.Worksheets.Item('All Members')
if($sheet.UsedRange.Rows.Count -ne 331 -or $sheet.Range('B9').Value2 -ne '=1+1' -or $sheet.Range('B9').HasFormula){throw 'Member rows or formula safety'}
if($book.Worksheets.Item('Data').Visible -ne 0){throw 'Hidden data'}
if($book.Worksheets.Item('Receipts').UsedRange.Rows.Count -ne 726){throw 'Receipts'}
if(!$sheet.AutoFilterMode -or !$excel.ActiveWindow.FreezePanes){throw 'Filter or frozen header'}
Write-Output "PASS Excel $($excel.Version) read-only, literal formula-like text, hidden payload, filters, frozen header"
foreach($ws in $book.Worksheets){ Write-Output "$($ws.Name) $($ws.UsedRange.Rows.Count - 1)" }
}catch{Write-Output $_.Exception.Message;Write-Output $_.InvocationInfo.PositionMessage;throw}finally{
if($book){$book.Close($false)}
if($excel){$excel.Quit()}
$sheet=$null;$ws=$null;$book=$null;$excel=$null;[GC]::Collect();[GC]::WaitForPendingFinalizers();Start-Sleep -Seconds 2
if((Split-Path -Parent $isolated) -eq $qa -and (Split-Path -Leaf $isolated) -like 'reader-*'){Remove-Item -LiteralPath $isolated -Recurse -Force -ErrorAction SilentlyContinue}
}