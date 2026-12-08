' Avvia il bridge di LLM Browser in finestra NASCOSTA (nessun prompt dei comandi).
' Usato per l'autopartenza: una copia di questo file sta nella cartella
' "Esecuzione automatica" di Windows (shell:startup), cosi' parte a ogni login.
' Log in bridge.log (sovrascritto a ogni avvio).
Dim dir
dir = "C:\Users\Giovanni\Desktop\App\llm-browser\bridge"
Dim sh
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
' 0 = finestra nascosta ; False = non aspettare la fine
sh.Run "cmd /c node bridge.js > ""bridge.log"" 2>&1", 0, False
