---
'@autotrice/sockatrice': minor
'@autotrice/data': minor
'@autotrice/web': patch
---

A rejected sign-in now says why instead of "Connection Closed". When the server turns down a username at sign-in or registration, Webatrice lists the server's naming rules the way desktop does: the length it allows, the punctuation it accepts, and any banned words or patterns. A wrong password, a banned or unactivated account, a server that only accepts registered accounts, a session already signed in elsewhere, and too many failed attempts each get their own message too; until now the disconnect that follows a rejected sign-in replaced every one of them with "Connection Closed". The "Create an account" dialog now stays open after the server rejects a registration, keeping what was typed and showing the reason under the field it concerns; until now the disconnect after the rejection started a new session, which closed the dialog and lost the message. Sockatrice adds `parseUsernameRules` and passes the parsed rules to `loginFailed` and `registrationUserNameError` as an optional second argument; Datatrice stores them as `loginUsernameRules`, read with `server.Selectors.getLoginUsernameRules`.
