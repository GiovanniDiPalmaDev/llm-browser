' Watchdog del bridge di LLM Browser, in finestra NASCOSTA.
' Avvia Node e lo riavvia da solo se si chiude/crasha (ciclo infinito, pausa 3s).
' Lancia Node DIRETTAMENTE (niente cmd: sotto Task Scheduler cmd da' 0xC0000142).
' Usato per l'autopartenza (cartella Esecuzione automatica o Attivita' pianificata).
' Per fermarlo: termina sia wscript.exe sia node.exe (o usa ferma-bridge.cmd).
Dim dir
dir = "C:\Users\Giovanni\Desktop\App\llm-browser\bridge"
Dim sh
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
Do
  ' 0 = nascosto ; True = aspetta che Node esca, poi riparte
  sh.Run """C:\Program Files\nodejs\node.exe"" bridge.js", 0, True
  WScript.Sleep 3000
Loop
