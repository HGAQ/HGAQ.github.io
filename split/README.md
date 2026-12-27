# AA 账本

一个纯静态的分账网站，地址是 <https://hgaq.github.io/split/>。没有构建步骤，改完文件推送即可。

| 文件 | 作用 |
| --- | --- |
| `core.js` | 金额、拆分、余额、最少转账、合并。不碰页面和网络 |
| `store.js` | 本机存储和云端同步 |
| `form.js` | 记一笔、记还款的表单 |
| `app.js` | 各个页面 |
| `ui.js` | 建节点、对话框、票面花纹 |
| `config.js` | 同步地址 |

## 数据存在哪

新建的群组会同时存进浏览器和 Firebase 数据库，群友打开同一个分享链接就共用一本账，改动实时出现。示例群组、从备份文件导入的群组和开通同步之前建的群组只存在本机，票面上会显示“开启同步”按钮。断网时照常能记，联网后自动补上。

两个人改了同一条记录时，以最后修改的为准。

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

## 其他

- 汇率来自 [fawazahmed0/exchange-api](https://github.com/fawazahmed0/exchange-api)，只作参考，记账时可以改。
- 数字字体是 [Besley](https://github.com/indestructible-type/Besley)，按 `besley-LICENSE.txt` 中的 SIL OFL 1.1 使用。
