' Starts MDR - RICE STORE with no window at all, so it can't be closed by accident.
' Use stop.bat to stop it.
Set shell = CreateObject("WScript.Shell")
folder = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\") - 1)
shell.Environment("PROCESS")("MDR_MINIMIZED") = "1"
args = ""
For Each a In WScript.Arguments
  args = args & " " & a
Next
shell.Run "cmd /c """"" & folder & "\start.bat""" & args & """", 0, False
