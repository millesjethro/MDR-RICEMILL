' Turns auto start on or off for MDR - RICE STORE. Run through the two .bat files next to it.
Set shell = CreateObject("WScript.Shell")
folder = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\") - 1)
exe = folder & "\mdr_rice_store.exe"
link = shell.SpecialFolders("Startup") & "\MDR - RICE STORE.lnk"
Set files = CreateObject("Scripting.FileSystemObject")
If WScript.Arguments.Count > 0 And WScript.Arguments(0) = "off" Then
  If files.FileExists(link) Then files.DeleteFile link
  MsgBox "Auto start is off.", 64, "MDR - RICE STORE"
ElseIf Not files.FileExists(exe) Then
  MsgBox "mdr_rice_store.exe was not found next to this file.", 48, "MDR - RICE STORE"
Else
  Set shortcut = shell.CreateShortcut(link)
  shortcut.TargetPath = exe
  shortcut.WorkingDirectory = folder
  shortcut.IconLocation = exe
  shortcut.Save
  MsgBox "Done. MDR - RICE STORE will open by itself each time you sign in to Windows.", 64, "MDR - RICE STORE"
End If
