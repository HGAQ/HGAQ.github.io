# Split

<https://hgaq.github.io/split/>，纯静态，没有构建步骤，改完推送即可。

- `core.js` 金额、拆分、最少转账、合并
- `store.js` 本机存储和云端同步
- `app.js` 页面，`form.js` 记一笔和还款，`owe.js` 谁欠谁的关系图
- `settle.js` 平账。平账记录 `k: 's'` 里的 `ids` 是它结清的账，这些账不再算进余额；删掉记录就恢复
- `splitwise.js` 读 Splitwise 导出的表格，`import.js` 导入界面；同一个群再导一次会更新原来的群组
- `account.js` 账号，`login.js` 登录界面。用户名和密码在本机算出一个存放位置和一把钥匙（PBKDF2 60 万次），云端 `splits/a…` 下只有加密后的群组清单；没有登录服务器，密码忘了只能在还登录着的设备上改
- `install.js` 装成手机 App。安卓装好后会出现在系统分享菜单里（`manifest.webmanifest` 的 `share_target`，由 `sw.js` 接收），iPhone 不支持
- `icons.js` 图标，来自 Phosphor Icons（MIT）
- 改了任何 js 或 css，把所有 `?v=11` 换成新的数字（`index.html`、各 import、`sw.js`），免得浏览器新旧文件混用

账目同时存在浏览器和 Firebase。没网也能记，联网后补传；同一条记录以最后修改的为准。汇率来自 [exchange-api](https://github.com/fawazahmed0/exchange-api)。

## 换一个数据库

`config.js` 里的 `SYNC_URL` 留空就会关掉同步，改回用链接传递账本。换成自己的 Firebase 项目：

1. 到 <https://console.firebase.google.com> 新建项目。
2. 在 Realtime Database 里创建数据库，选锁定模式。
3. 在“规则”页贴上下面的内容，然后发布：

   ```json
   {
     "rules": {
       "splits": {
         "$gid": {
           ".read": "$gid.length >= 20",
           ".write": "$gid.length >= 20 && newData.exists()",
           "meta": {
             ".validate": "newData.child('u').isNumber() && (!data.exists() || newData.child('u').val() >= data.child('u').val())"
           },
           "members": {
             "$id": {
               ".validate": "newData.child('u').isNumber() && (!data.exists() || newData.child('u').val() >= data.child('u').val())"
             }
           },
           "tx": {
             "$id": {
               ".validate": "newData.child('u').isNumber() && (!data.exists() || newData.child('u').val() >= data.child('u').val())"
             }
           },
           "$other": { ".validate": false }
         }
       }
     }
   }
   ```

4. 复制“数据”页顶部的网址（形如 `https://xxx-default-rtdb.firebaseio.com`），填进 `config.js` 的 `SYNC_URL`，推送。

群组编号是 24 位随机字符，相当于这本账的钥匙：没有链接的人猜不到，也列不出有哪些群组；拿到链接的人可以查看和修改。
