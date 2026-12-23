using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Threading;
[assembly: AssemblyTitle("Personal Proxy Browser Setup")]
[assembly: AssemblyVersion("1.0.0.0")]
class Setup {
 const string Name="Personal Proxy Browser", AppFile="ProxyBrowser.exe";
 const string Key=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalProxyBrowser";
 static string Base=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","PersonalProxyBrowser");
 static string Bin=Path.Combine(Base,"Application");
 static string Data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),Name);
 static string Me=Assembly.GetExecutingAssembly().Location;
 static string Desktop=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),Name+".lnk");
 static string Start=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Name+".lnk");
 static bool Ask(string text){return MessageBox.Show(text,Name,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes;}
 static void Link(string file) {
   dynamic w=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
   dynamic l=w.CreateShortcut(file);l.TargetPath=Path.Combine(Bin,AppFile);l.WorkingDirectory=Bin;l.Save();
 }
 static void Unlink(string file){
   if(!File.Exists(file))return;
   dynamic w=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
   if(String.Equals(w.CreateShortcut(file).TargetPath,Path.Combine(Bin,AppFile),StringComparison.OrdinalIgnoreCase))File.Delete(file);
 }
 static void Uninstall(){
   if(!Ask("确认卸载 Personal Proxy Browser？请先关闭浏览器。"))return;
   bool purge=Ask("是否同时永久删除安装版的用户数据？选择“否”保留所有配置、收藏及账号。");
   if(Directory.Exists(Bin)&&File.Exists(Path.Combine(Bin,AppFile)))Directory.Delete(Bin,true);
   Unlink(Desktop);Unlink(Start);Registry.CurrentUser.DeleteSubKeyTree(Key,false);
   using(var command=Registry.CurrentUser.OpenSubKey(@"Software\Classes\PersonalProxyBrowser.URL\shell\open\command")){
     if(command!=null&&Convert.ToString(command.GetValue("")).Contains(Bin)){
       Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\PersonalProxyBrowser.URL",false);
       Registry.CurrentUser.DeleteSubKeyTree(@"Software\Clients\StartMenuInternet\PersonalProxyBrowser",false);
       using(var reg=Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications",true))if(reg!=null)reg.DeleteValue("PersonalProxyBrowser",false);
     }
   }
   if(purge&&Directory.Exists(Data))Directory.Delete(Data,true);
   string helper=Path.Combine(Base,"Uninstall.exe");
   if(File.Exists(helper))File.Delete(helper);
   MessageBox.Show("卸载完成。",Name);
 }
 static void Extract(string dest){
   Directory.CreateDirectory(dest);
   string prefix=Path.GetFullPath(dest)+Path.DirectorySeparatorChar;
   using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
   using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
     foreach(var item in zip.Entries){
       var p=Path.GetFullPath(Path.Combine(dest,item.FullName));
       if(!p.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
       if(item.Name=="")continue;
       Directory.CreateDirectory(Path.GetDirectoryName(p));
       item.ExtractToFile(p,false);
     }
   }
   if(!File.Exists(Path.Combine(dest,AppFile))||!File.Exists(Path.Combine(dest,@"resources\app\main.js")))throw new InvalidDataException();
 }
 static void Install(bool test,bool fail){
   if(!test&&!Ask("为当前 Windows 用户安装或更新 Personal Proxy Browser 1.0.0？请先关闭已安装的版本。"))return;
   Directory.CreateDirectory(Base);
   var id=Guid.NewGuid().ToString("N");
   var stage=Path.Combine(Base,"staging-"+id);
   var old=Path.Combine(Base,"previous-"+id);
   var helper=Path.Combine(Base,"Uninstall.exe");
   var oldHelper=Path.Combine(Base,"uninstaller-"+id+".exe");
   bool moved=false,installed=false,replaced=false;
   try{
     Extract(stage);
     if(Directory.Exists(Bin)){
       if(!File.Exists(Path.Combine(Bin,AppFile)))throw new IOException("目标文件夹已有其他文件。");
       Directory.Move(Bin,old);moved=true;
     }
     Directory.Move(stage,Bin);installed=true;
     if(fail)throw new IOException("rollback test");
     if(test)return;
     if(File.Exists(helper)){File.Move(helper,oldHelper);replaced=true;}
     File.Copy(Me,helper);
     Link(Start);if(Ask("创建桌面快捷方式？"))Link(Desktop);
     using(var key=Registry.CurrentUser.CreateSubKey(Key)){
       key.SetValue("DisplayName",Name);key.SetValue("DisplayVersion","1.0.0");
       key.SetValue("DisplayIcon",Path.Combine(Bin,AppFile));key.SetValue("UninstallString","\""+helper+"\" /uninstall");
     }
   }catch{
     if(installed&&Directory.Exists(Bin))Directory.Move(Bin,stage);
     if(moved)Directory.Move(old,Bin);
     if(replaced){if(File.Exists(helper))File.Delete(helper);File.Move(oldHelper,helper);}
     throw;
   }finally{
     if(Directory.Exists(stage))Directory.Delete(stage,true);
   }
   if(File.Exists(oldHelper))File.Delete(oldHelper);
   if(Directory.Exists(old))try{Directory.Delete(old,true);}catch{}
   if(Ask("安装完成，立即启动？"))Process.Start(Path.Combine(Bin,AppFile));
 }
 [STAThread] static int Main(string[] args){
   var mode=args.Length==0?"":args[0];
   try{
     if(mode=="/test"){
       Base=Path.Combine(Path.GetTempPath(),"ppb-setup-"+Guid.NewGuid().ToString("N"));Bin=Path.Combine(Base,"Application");
       try{
         Directory.CreateDirectory(Bin);File.WriteAllText(Path.Combine(Bin,AppFile),"old");
         try{Install(true,true);}catch(IOException e){if(e.Message!="rollback test")throw;}
         if(File.ReadAllText(Path.Combine(Bin,AppFile))!="old")return 2;
         Install(true,false);
         return File.Exists(Path.Combine(Bin,@"resources\app\index.html"))?0:3;
       }finally{if(Directory.Exists(Base))Directory.Delete(Base,true);}
     }
     if(mode=="/uninstall"||String.Equals(Path.GetFileName(Me),"Uninstall.exe",StringComparison.OrdinalIgnoreCase)){
       var temp=Path.Combine(Path.GetTempPath(),"ppb-remove-"+Guid.NewGuid().ToString("N")+".exe");File.Copy(Me,temp);Process.Start(temp,"/remove");return 0;
     }
     if(mode=="/remove"){Thread.Sleep(500);Uninstall();return 0;}
     Install(false,false);return 0;
   }catch(Exception e){if(mode!="/test")MessageBox.Show(e.Message,Name);return 1;}
 }
}