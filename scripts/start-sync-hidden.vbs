Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "D:\Nuqta-AIStudio"
shell.Run """C:\Program Files\nodejs\node.exe"" --env-file=.env scripts\serve-dist.mjs", 0, False
