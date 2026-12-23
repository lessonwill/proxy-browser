# Personal Proxy Browser

**Windows x64 · Electron 44.4.5** · [MIT](LICENSE) &nbsp; | &nbsp; [English](#english) · [简体中文](#简体中文) · [Releases](https://github.com/lessonwill/proxy-browser/releases/latest)

## English

Choose a proxy for a single tab, sign into two accounts on the same site, and keep both tabs in one window. The toolbar shows the current route and the address bar shows the active account container.

### Download and run

| Windows x64 | Getting started | Profile location |
| --- | --- | --- |
| [Portable ZIP](https://github.com/lessonwill/proxy-browser/releases/latest/download/ProxyBrowser-Portable-win-x64.zip) | Extract the entire ZIP into a writable folder. Run `ProxyBrowser.exe` next to `App`. | `Data` next to the launcher |
| [MSI installer](https://github.com/lessonwill/proxy-browser/releases/latest/download/ProxyBrowser-Setup-win-x64.msi) | Double-click the MSI. Open **Personal Proxy Browser** from the Start menu. | `%APPDATA%\Personal Proxy Browser` |
| [Source](#build-from-source) | Run `npm start` in the project directory. | `user-data` in the project directory |

Both downloads are unsigned. They include no personal profiles, saved accounts or proxy settings. Compare the download with [SHA256SUMS.txt](https://github.com/lessonwill/proxy-browser/releases/latest/download/SHA256SUMS.txt) using PowerShell.

~~~powershell
Get-FileHash .\ProxyBrowser-Portable-win-x64.zip -Algorithm SHA256
Get-FileHash .\ProxyBrowser-Setup-win-x64.msi -Algorithm SHA256
~~~

- **Portable updates** — Quit the browser, including its tray icon. Back up `Data`. Extract the new version into a fresh folder, then transfer your existing `Data`. Keep the launcher, `App` and `Data` together. A clean copy needs only the launcher and `App`. Never share a used profile.
- **Installed updates** — The MSI installs for the current Windows user under `%LOCALAPPDATA%\Programs\PersonalProxyBrowserMSI\Application`. If migrating from the old EXE installer, back up the installed profile, uninstall the old version while keeping its data, then install the MSI. Both use the same installed profile. Remove the MSI in Windows Settings → Apps. Uninstalling leaves the profile in place.
- **Data portability** — Profiles for source, portable and installed builds are separate. Settings, bookmarks, proxy definitions and password backups have separate exports. Proxy exports omit credentials. Windows-protected passwords and contacts may not work on a different machine or Windows account.

### Give a tab its own proxy

1. Right-click **Proxy** and save a named HTTP, HTTPS, SOCKS5 or PAC profile. For a fixed proxy, enter an address such as `http://127.0.0.1:7890`. HTTP and HTTPS credentials go in the separate sign-in fields.
2. Click **Proxy** on a new tab, or right-click a web tab → **Tab proxy**. Choose **Browser default**, **System** or a saved route. Switching reloads that tab, so save edits first. Hover over its badge to see the full route name. **Change browser default…** and Ctrl+Shift+P affect the shared default.
3. Select a route before signing in when possible. Splitting a shared session creates a separate store without copying credentials. You may need to sign in again. **Original session** returns to the shared login. Later route changes reuse the independent session when no other tab or download shares it. A site may still ask you to verify a changed IP.
4. Duplicates and links opened by a page inherit the session. Changing the route for one of those tabs separates it. Switching containers retains a manually chosen route and isolates account data.
5. Turn on **⋮ → Continue where you left off** to restore the main window and its routes. Workspaces and Ctrl+Shift+T also restore tabs. Private windows, temporary containers and sessions created by automatic proxy rules do not persist across restarts. `tab-sessions.json` indexes separate Chromium partitions. Clearing a container includes its separate sessions.

**Connection limits.** Manual routes take precedence over automatic rules. For a tab assigned a fixed proxy or PAC route, the browser blocks direct exceptions, unresolved routes and results containing `DIRECT` for intercepted HTTP(S) and WebSocket requests. A deleted route shows **Blocked** until you choose another one. System mode can allow direct traffic unless the container blocks it. These controls cover browser requests only and do not isolate every UDP flow or other applications.

### Use multiple accounts

Right-click **+** on the tab strip to create a container. Choose its name, color, icon and proxy. For example, keep your personal ChatGPT login in a regular tab and open the same site in a permanent Work container to sign into another account.

- The colored tab underline and identity button identify the container. Click the button or right-click a tab to switch. Only the URL transfers, so save forms first. Links, bookmarks and bookmark folders can open in a chosen container.
- Manage containers from **⋮ → Multi-account containers** or Settings. Hiding tabs affects only the current window. Pages can keep running and appear in tab search. Close the container’s tabs in all windows and wait for downloads to finish before clearing or deleting it.
- Cookies, local storage and IndexedDB are separate across containers. Tabs in the same container share them unless separated manually. Permanent sessions can outlast a restart, subject to expiry and clear-on-exit settings. Temporary containers last until exit and still record history. Private windows do not use containers.
- Bookmarks, history, downloads, saved passwords and zoom preferences are shared within a browser profile. Camera and microphone access is denied by default in isolated sessions.
- Assign domains and subdomains to permanent containers. Proxy rules take priority. Manually chosen containers keep their identity across navigation. Desktop shortcuts include the entire URL, so avoid temporary login links.
- Container exports include permanent identities, appearance, proxy references, direct-connection policy and site rules. Imports create new identities and preserve existing rules. Reassign missing proxies before opening an imported container. Only import trusted files.

### Everyday controls

| Action | Shortcut or menu |
| --- | --- |
| New tab, window, private window | Ctrl+T, Ctrl+N, Ctrl+Shift+N |
| Search tabs, previous tab, reopen a closed tab | Ctrl+Shift+A, Ctrl+Q, Ctrl+Shift+T |
| Zoom and reset | Ctrl with +, − or the mouse wheel, Ctrl+0 |
| Bookmark, manage bookmarks, history, downloads | Ctrl+D, Ctrl+Shift+O, Ctrl+H, Ctrl+J |
| Save page, print preview, view source, developer tools | Ctrl+S, Ctrl+P, Ctrl+U, F12 or Ctrl+Shift+I |
| Full screen, task manager, default proxy cycle | F11, Shift+Esc, Ctrl+Shift+P |

- Customize the home page, search engine, startup pages and shortcuts. Bulk shortcuts use one `name|URL|group|icon text` entry per line. Drag to reorder.
- Right-click tabs to pin, mute, lock, group, split or sleep. Select multiple tabs with Ctrl or Shift. Moving a tab to another window reloads its URL and loses its navigation stack. History can restore a closed window and its active tab.
- Page display settings include default zoom, fonts, dark pages and fixed width. Choose a width greater than the viewport for horizontal scrolling. Embedded frames, canvases and dynamic layouts may scroll separately. Move the pointer to the top in full screen to reveal the toolbar.
- Import Chrome or Edge bookmarks from HTML or a Bookmarks file. Checking links contacts the selected sites. History is stored in SQLite, with a compatibility copy of the most recent 1,000 URLs. Downloads can resume when the server supports ranges and the partial file and validators still match. Clearing the list keeps the downloaded files.
- Page tools include screenshots, reading view, encoding options, refresh timers and picture-in-picture. Translation sends the URL or selected text to Google after confirmation. Drag with the right mouse button left, right, up or down for back, forward, reload or close.
- The password manager supports HTTPS sign-in suggestions, generation, updates and encrypted backups. Viewing passwords requires Windows Hello. Verification before filling is optional. Contact filling targets empty, visible, standard autocomplete fields and never submits the form.
- Automatic tab sleep is off by default and skips active edits, audio, pinned and locked tabs. Hardware acceleration changes take effect on restart. Office tools include always-on-top, bulk URLs, CSV and Excel paste, PDF merging, notes, highlights and custom shortcuts. Page change monitoring reloads only enabled tabs and stops on edits.

### Proxy rules, language and privacy

Shared proxy settings support bypass lists and PAC rules. **Block direct** in a container or strict PAC profile rejects direct fallbacks, including intentional exceptions. Changing the shared route closes old connections. Refresh open pages as needed. Windows proxy settings stay unchanged.

The most specific matching domain wins. Rule-created proxy tabs in the same window share a temporary session for the same route. Their subresources and later navigations keep that route. A corrupt `routes.json` stops startup so you can check its `.bak1` to `.bak3` backups. A private window uses the profile's default proxy without persisting cookies or history. New browser profiles inherit the default address and require separate credentials.

After a cross-site redirect, open **Proxy** to see the source and destination. **Open original homepage with another proxy** visits the source origin in an isolated tab through another fixed route. It omits the old path, query and form data. A direct exception for the original site blocks that retry. Your default stays unchanged.

The connection indicator describes the last visit or check. Speed tests contact `example.com` and the exit-IP check contacts `api.ipify.org`. HTTPS upgrades and cross-host cookie filtering can affect sign-in. Only Electron-compatible unpacked extensions are supported.

The interface and preferred website language default to US English. Change them independently in **Settings → Preferences**, click **Apply** and restart. Each profile sends its own Accept-Language header. Scripts see the first profile's process-wide locale. Sites may also use IP location, account settings or cookies. The default user agent follows the bundled Chromium major version in Windows Chrome format. Per-tab overrides change the string alone.

### Build from source

Use Windows x64, Git, Node.js and npm. Run in PowerShell. The first run downloads the Electron runtime if needed.

~~~powershell
git clone https://github.com/lessonwill/proxy-browser.git
cd proxy-browser
npm ci
npm start
~~~

Close the browser before packaging. Use a clean checkout with the .NET Framework compiler and .NET 8 SDK installed. Choose a fresh output directory for each build. The MSI build creates both downloads and a checksum file.

~~~powershell
npm ci --prefix build-tools
dotnet tool install wix --version 4.0.6 --tool-path .\build-tools\wix --allow-roll-forward
.\build-msi.ps1 -Wix "$PWD\build-tools\wix\wix.exe" -Out release-msi
~~~

For the portable build alone, run `.\build.ps1 -Out release-portable -PortableOnly`. See [test notes](TEST-REPORT.md) for isolated test scenarios. Use fresh copies for testing. Automatic app updates are not configured. Download updates from GitHub Releases.

### License

Personal Proxy Browser is distributed under the [MIT License](LICENSE). Copyright © 2026 lessonwill. Starting with v1.0.1, both Windows packages include `LICENSE-ProxyBrowser.txt` in the portable `App` folder or the installed `Application` folder.

### Third-party notices

The Windows packages include Electron’s MIT license and copyright notice in `LICENSE`, Chromium notices in `LICENSES.chromium.html`, and the PDF library notices. See the [license index](THIRD-PARTY-NOTICES.md) for locations. These licenses cover their respective components.

## 简体中文

Personal Proxy Browser 是一款 Windows 桌面浏览器。你可以为单个标签页选择代理，在同一窗口登录同一网站的多个账号，并按域名自动选择线路。工具栏显示当前代理，地址栏显示账号容器。

### 下载与启动

| Windows x64 | 使用方法 | 个人资料位置 |
| --- | --- | --- |
| [便携版 ZIP](https://github.com/lessonwill/proxy-browser/releases/latest/download/ProxyBrowser-Portable-win-x64.zip) | 完整解压到可写目录，运行与 `App` 同级的 `ProxyBrowser.exe` | 启动器旁的 `Data` |
| [安装版 MSI](https://github.com/lessonwill/proxy-browser/releases/latest/download/ProxyBrowser-Setup-win-x64.msi) | 双击安装包，安装后在开始菜单打开 **Personal Proxy Browser** | `%APPDATA%\Personal Proxy Browser` |
| [源码版](#从源码运行) | 在项目目录执行 `npm start` 或运行 `Start-Browser.cmd` | 项目内的 `user-data` |

两个包均未签名，不附带个人资料、已保存的账号或代理配置。下载后在 PowerShell 中计算所选文件的哈希值，与 [SHA256SUMS.txt](https://github.com/lessonwill/proxy-browser/releases/latest/download/SHA256SUMS.txt) 核对。

~~~powershell
Get-FileHash .\ProxyBrowser-Portable-win-x64.zip -Algorithm SHA256
Get-FileHash .\ProxyBrowser-Setup-win-x64.msi -Algorithm SHA256
~~~

- **便携版升级** — 完全退出浏览器，包括系统托盘中的进程。备份 `Data`，将新版解压到新目录，再迁入原有 `Data`。移动时保留启动器、`App` 和 `Data`。新建空白副本只需复制启动器和 `App`，首次启动会创建 `Data`。请勿分享使用过的个人资料。
- **安装版升级** — MSI 安装到当前用户的 `%LOCALAPPDATA%\Programs\PersonalProxyBrowserMSI\Application`。如使用过旧版 EXE 安装器，请先备份安装版资料，卸载旧版时选择保留数据，再安装 MSI。两者共用安装版资料目录。可在 Windows 设置 → 应用中卸载 MSI，个人资料会保留。
- **数据迁移** — 源码版、便携版和安装版的资料相互独立。配置、书签、代理列表和密码备份分别导出。代理列表不含凭据。Windows 加密的密码和联系人可能无法跨电脑或 Windows 账号使用。

### 单个标签页的代理

1. 右键工具栏的 Proxy，在管理页保存代理配置。名称可用地区或线路编号。
2. 在新标签页先点击 Proxy，或右键任意网页标签选择 Tab proxy。选择 Browser default 跟随浏览器默认线路，System 跟随 Windows，或点选已保存的代理。切换会重新加载该页，请先保存正在编辑的内容。标签上显示所选线路，悬停可查看完整名称。菜单中的 Change browser default… 和 Ctrl+Shift+P 用于切换共享默认代理。
3. 建议先选代理，再登录网站。普通标签和同一容器中的标签原本共享会话。首次分离会话时不会复制登录凭据，可能需要重新登录。选 Original session 可回到原会话。独立会话未与其他标签或下载共用时，再次换线路会沿用同一份 Cookie 和网站存储。网站仍可能因 IP 变化要求验证。复制标签、在网页中打开新链接时沿用当前会话，单独改线时再分离。切换容器会隔离账号，保留手动选择的线路。
4. 开启 ⋮ → Continue where you left off 可在重启后恢复主窗口的网页和代理。工作区和 Ctrl+Shift+T 也支持恢复。无痕、临时容器及通过原有网站代理规则创建的临时会话不跨重启。独立标签页的会话索引存放在当前用户的 tab-sessions.json，网站数据在各自的 Chromium 分区内。清除或删除容器会一并清除其独立标签会话。退出清理设置仍生效。
5. 手动选择的线路优先于自动网站规则。选择固定代理或 PAC 时会拦截网页 HTTP(S) 和 WebSocket 的直连例外、含 DIRECT 的结果和无法解析的代理。代理被删除后恢复对应网页会显示 Blocked，可重新选线路。System 以及处于系统模式的 Browser default 允许 Windows 决定是否直连，仍受容器禁止直连设置约束。此保护限于浏览器可拦截的请求，不覆盖系统其他应用或所有 UDP 流量。

### 多账号容器

右键标签栏的「＋」→「新建容器」。填写名称，选择颜色、图标和代理，点「保存并打开」。例如普通标签保留已登录的个人 ChatGPT，再创建「工作」永久容器访问 chatgpt.com 并登录第二个账号。无需重复添加同一个代理。不同用户分别管理各自的容器。

- 地址栏右侧显示当前身份，标签底部显示对应颜色。点击身份按钮或右键标签页可以换容器并重新加载网址。未提交的表单和导航栈不会转移。复制标签页和从网页新开的链接沿用当前身份。右键链接、收藏或收藏文件夹可指定目标容器。
- 「⋮ → 多账号容器」或「设置 → 用户与隐私 → 多账号容器」可新建、编辑、排序、显示和隐藏。隐藏只影响本窗口的标签栏，网页仍可运行，搜索标签可再次打开。编辑内可以单独清除网站数据或删除容器，需先关闭各窗口内该容器的标签并等待下载结束。
- 普通标签、不同容器分别保存 Cookie、LocalStorage 和 IndexedDB。同一容器的多个标签和窗口默认共用网站会话，手动分离的标签页除外。永久容器可跨重启保留有效登录。网站可主动使登录过期，退出清理设置也会生效。临时容器存活到浏览器退出。无痕窗口不使用容器。容器共用当前用户的收藏、历史、下载记录、密码管理器和缩放偏好。临时容器也会留下历史，不能替代无痕窗口。与原独立标签一样，容器网页的摄像头、麦克风等权限默认拒绝。
- 开启「⋮ → 启动时恢复上次网页」后会恢复主窗口的永久容器标签。Ctrl+Shift+T 恢复最近关闭的标签。永久容器还可用于工作区、恢复关闭的窗口和桌面快捷方式。在永久容器中访问目标网站，再点击地址栏身份按钮 → 创建桌面快捷方式。快捷方式包含完整网址，避免使用临时授权链接。
- 「网站规则」接受域名和子域名，从普通标签访问时自动进入永久容器。已有网站代理规则优先。手动打开的容器和独立标签继续使用所选身份及线路。跨容器重新打开只访问网址，不传递表单数据。
- 每个容器可以跟随默认代理、跟随系统或选择已保存的固定代理或 PAC。可在工具栏右键「代理」保存更多配置。容器的「禁止直连」针对网页 HTTP(S) 和 WebSocket 请求，代理解析包含 DIRECT、命中直连例外或解析失败时会拦截。此选项不提供系统级网络隔离。切换代理会断开旧连接，已有网页需要刷新。
- 「导出配置」只包含永久容器名称、标识、外观、代理引用、禁止直连选项和网站规则。文件不含密码、代理凭据或会话。导入会创建新身份，保留已有同域规则，重名时添加序号。缺少原代理的容器需要重新选择代理后才能打开。仅导入可信配置。

### 常用操作

默认 User-Agent 使用 Windows 桌面版 Chrome 格式，主版本号跟随内置 Chromium。可在“网页工具”单独修改当前标签的 User-Agent，清空后点“应用”即可恢复默认。此设置只调整 User-Agent 字符串，其他浏览器能力和 Client Hints 仍由内核提供。

- Ctrl+T 打开本地首页。自定义首页能选背景、快捷方式、搜索引擎和多个启动网址。点添加快捷方式可填写名称、网址、组名及图标文字。右键可编辑或删除，拖至其他快捷方式可排序或移动到其他分组。批量配置时每行按 `名称|网址|分组|图标文字` 填写，行顺序即显示顺序。
- Ctrl+Shift+A 搜索标签。右键可固定、静音、锁定、分组、分屏和休眠。Ctrl 或 Shift 多选，Ctrl+Q 切换最近使用的标签，Ctrl+Shift+T 恢复关闭标签。历史页中选择“最近关闭及设置”可在新窗口恢复一组网页和原来的活动标签。Ctrl+N 新窗口，Ctrl+Shift+N 无痕窗口。跨窗口移动会重新加载网页，表单与前后导航栈不能转移。
- Ctrl+加号、减号或 Ctrl+滚轮缩放，Ctrl+0 重置。菜单的网页显示可输入比例、设置默认缩放、字号、深色网页、固定宽度和横向滚动。需要横滚时把固定宽度设为大于可视区域的数值。内部滚动区域、画布、嵌入框架和动态页面可能需要网站自身支持。F11 全屏后鼠标移到顶部可显示工具栏。
- Ctrl+D 收藏，Ctrl+Shift+O 管理收藏，Ctrl+H 历史，Ctrl+J 下载。可导入 Chrome 或 Edge 的 HTML 或 Bookmarks 文件。右键收藏文件夹可全部打开、移动或重命名。检查链接会访问勾选的网址，部分网站会拒绝 HEAD。
- 历史逐次写入 history.sqlite。首次运行自动读取旧 history.json，之前合并过的重复访问无法还原独立时间点。保留最近 1000 个网址的 JSON 兼容副本。下载默认询问保存路径。正常退出后，支持范围请求且提供文件校验标识的下载可在下载页点重试，确认续传。取消、不完整元数据、无痕会话、服务器变化或文件丢失可能导致需要重新下载。清除下载记录不删除实际文件。
- Ctrl+S 保存网页，Ctrl+P 设置打印参数和预览，Ctrl+U 源代码，F12 或 Ctrl+Shift+I 开发者工具。网页工具可截图、阅读正文、按指定编码重新读取、设置刷新和画中画。翻译需确认向 Google 发送网页地址或选中文字。右键拖动左、右、上、下依次后退、前进、刷新、关闭。
- 密码管理页支持 HTTPS 登录建议、选择账号、生成密码、更新、禁止保存、Windows Hello 和加密备份。查看已保存的密码始终要求 Windows Hello 验证，填充前验证可选。打开对应登录页后点密码框，从建议中选择。提交新账号或修改密码后，浏览器在当前标签弹出确认框，确认登录成功后再点击保存。联系信息仅按要求填入带标准 autocomplete 属性的空白可见字段，不会自动提交。
- Shift+Esc 打开任务管理器。内存统计按进程显示。自动休眠默认关闭，启用后跳过有输入、播放声音、固定、锁定和部分活动中的标签。缓存占用超过上限后定期清理。硬件加速重启生效。
- 办公工具支持置顶、批量网址、CSV、Excel 粘贴、合并已加载网页 PDF、便签、临时高亮和自定义快捷键。页面变化提醒仅对明确开启的标签定时重新加载并比较正文，编辑后会停止。长截图受页面及图像尺寸限制。

### 独立代理与用户

点击工具栏代理按钮可切换当前标签页的配置，右键直接打开管理页，选择系统、HTTP、HTTPS、SOCKS5 或 PAC。固定代理填写类似 http://127.0.0.1:7890 的地址，账号和密码用下方单独字段保存为配置。HTTP 和 HTTPS 代理支持认证。Ctrl+Shift+P 轮换。固定模式不主动回退到系统，例外域名直连，默认沿用 PAC 脚本的路由决定。可勾选“PAC 禁止直连”，在应用发起网页请求前检查解析结果。未得到代理地址或结果中含 DIRECT 时拦截，包括备用直连。此项会拦截脚本中有意设置的直连，作用范围是应用能拦截的网页请求，不提供系统级网络隔离。若某域名应走系统设置，可在网站规则中选跟随系统。系统代理设置保持不变。

网站规则按顶层目标域名和子域名匹配，优先最具体的子域名。规则冲突时拒绝导入。routes.json 损坏时会中止启动并保留文件，可检查同目录下的 .bak1 至 .bak3 备份。命中后用独立代理标签打开，该标签的子资源和后续导航沿用同一会话。同一窗口内相同代理配置的独立标签共享临时登录状态。由网站规则创建的临时代理标签不写入会话恢复或工作区。普通标签和无痕窗口共用当前用户的默认代理配置，无痕会话不持久化历史和 Cookie。不同用户的持久化资料独立。新建用户继承默认代理地址，凭据需要单独设置。

浏览器界面和网页首选语言各自默认使用 English（美国英语）。已有明确选择的用户保留原设置。进入 Settings → Preferences，使用 Language 更改界面语言，使用 Preferred website language 单独更改网页首选语言，也可以选择 Match interface language 跟随界面。点击 Apply 后完全退出并重新打开浏览器，网页语言设置生效。普通、无痕、容器和独立代理标签都会按本用户的偏好发送 Accept-Language。网页脚本读取的首选语言由首个启动用户决定，同一进程内共享。网站仍可根据出口 IP、账号和 Cookie 等选择页面。

浏览器按服务器的跳转地址正常导航。网页跳转到其他主机后，点击工具栏代理按钮可查看原站和目标站。选择“用其他独立代理打开原站首页”，再选择已保存的另一条固定代理，即可在独立标签中访问原站根地址。只有一条线路时，请先用“添加其他固定代理”进入管理页，填写另一条可用代理并“保存为配置”，再返回原标签操作。重开首页不携带原路径、参数或表单，不切换默认代理。若原站命中所选代理的直连例外，将停止本次重开。后续导航仍遵循所选配置的例外规则。更换线路可能改变网站看到的出口 IP。

连接状态反映最近访问或检测，不能证明所有请求的完整路径。测速请求 example.com，出口 IP 主动请求 api.ipify.org。隐私设置提供 HTTPS 优先和跨主机请求 Cookie 过滤，可能影响部分登录流程。已解压扩展仅限 Electron 兼容的扩展。独立路由会话默认拒绝网站权限。

### 设置、安装与更新

菜单中打开设置，可选择中文或英文、托盘最小化、恢复上次启动和备份偏好。部分错误消息和系统对话框仍有中文。重置偏好保留账号、隐私与独立代理。设置文件轮换保留最多三份备份。设为默认浏览器需先注册，再在 Windows 中选择。当前未配置自动更新，请从 GitHub Releases 下载新版本。

### 从源码运行

在 Windows x64 上安装 Git、Node.js 和 npm，在 PowerShell 中运行以下命令。首次启动时如缺少 Electron 运行库，程序会自动下载。

~~~powershell
git clone https://github.com/lessonwill/proxy-browser.git
cd proxy-browser
npm ci
npm start
~~~

打包前请关闭浏览器。使用干净的源码目录，准备好 .NET Framework 编译器和 .NET 8 SDK。每次构建应使用新的输出目录。以下命令生成 MSI、便携版 ZIP 和校验文件。

~~~powershell
npm ci --prefix build-tools
dotnet tool install wix --version 4.0.6 --tool-path .\build-tools\wix --allow-roll-forward
.\build-msi.ps1 -Wix "$PWD\build-tools\wix\wix.exe" -Out release-msi
~~~

只制作便携版可运行 `.\build.ps1 -Out release-portable -PortableOnly`。测试范围见[测试记录](TEST-REPORT.md)。请使用单独的副本进行测试。

### 项目许可

Personal Proxy Browser 采用 [MIT 许可证](LICENSE) 发布。版权所有 © 2026 lessonwill。自 v1.0.1 起，便携版的 `App` 目录和安装版的 `Application` 目录都包含项目许可证 `LICENSE-ProxyBrowser.txt`。

### 第三方许可

发行包内的 `LICENSE` 保留 Electron 的 MIT 许可及版权声明，`LICENSES.chromium.html` 包含 Chromium 及随附组件的声明。PDF 相关依赖的许可位置见[第三方许可索引](THIRD-PARTY-NOTICES.md)。这些许可分别适用于对应组件。
