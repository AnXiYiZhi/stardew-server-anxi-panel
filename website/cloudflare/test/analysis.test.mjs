import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, redact } from '../src/analysis.mjs'

const cases = [
  ['星露谷开服需要什么配置？', 'requirements-help', '安装部署'],
  ['开服时如何避免丢档？', 'data-loss-help', '存档备份'],
  ['怎么登不上 Steam 了', 'steam-auth-error', '账号验证'],
  ['Steam 登录不上', 'steam-auth-error', '账号验证'],
  ['Mod ZIP 上传失败怎么办', 'mod-install-error', '模组管理'],
  ['希望面板增加深色模式', 'theme-request', '其他'],
  ['怎样给管理员设置玩家管理权限', 'players-help', '其他'],
  ['能不能增加一个存档备份功能', 'save-backup-request', '存档备份'],
  ['浏览器打不开面板了，怎么排查？', 'panel-access-error', '安装部署'],
  ['面板访问超时怎么办', 'panel-access-error', '安装部署'],
  ['飞牛 Docker 如何部署？', 'deploy-help', '安装部署'],
  ['启动服务器失败', 'world-start-error', '安装部署'],
  ['下载 SMAPI 总是失败', 'smapi-error', '安装部署'],
  ['Steam 登录卡住，手机确认不了', 'steam-auth-error', '账号验证'],
  ['收不到 Steam Guard 验证码怎么办？', 'steam-auth-error', '账号验证'],
  ['管理员密码忘记了怎么办', 'panel-auth-help', '账号验证'],
  ['外网的好友连不上', 'network-error', '联机连接'],
  ['朋友一直进不去农场', 'network-error', '联机连接'],
  ['Steam 邀请码一直不显示', 'invite-error', '联机连接'],
  ['更新后存档上传失败了', 'save-import-error', '存档备份'],
  ['ZIP 导入旧档失败', 'save-import-error', '存档备份'],
  ['怎么把老档搬到服务器？', 'save-import-help', '存档备份'],
  ['如何设置自动备份？', 'save-backup-help', '存档备份'],
  ['原房主角色怎么保留？', 'save-owner-help', '存档备份'],
  ['面板更新后我的存档全没了', 'data-loss-error', '存档备份'],
  ['我的 Mod 缺少前置依赖怎么办？', 'mod-dependency-error', '模组管理'],
  ['如何给好友同步模组？', 'mod-sync-help', '模组管理'],
  ['MOD 怎么安装？', 'mod-install-help', '模组管理'],
  ['如何更新 AnxiPanel 面板', 'upgrade-help', '面板更新'],
  ['检查升级范围怎么一直在转？', 'upgrade-world-error', '面板更新'],
  ['希望增加定时重启功能', 'restart-request', '其他'],
  ['能否支持手机端操作？', 'mobile-request', '其他'],
]
for (const [message, topic, category] of cases) {
  test(message, () => {
    const result = analyze(message)
    assert.equal(result?.topic, topic)
    assert.equal(result.category, category)
    assert.match(result.kind, /^(使用求助|疑似缺陷|功能建议)$/)
    assert.match(result.priority, /^(high|medium|low)$/)
    assert.ok(Object.values(result).every(v => typeof v === 'string' && v.length > 0))
  })
}

test('prioritizes data loss and distinguishes requests from incidents', () => {
  assert.equal(analyze('我的存档丢失，怎么办？').priority, 'high')
  assert.equal(analyze('怎么避免丢档？').priority, 'medium')
  assert.equal(analyze('希望增加定时备份').priority, 'low')
  assert.equal(analyze('升级后面板打不开').priority, 'high')
  assert.equal(analyze('模组安装失败').kind, '疑似缺陷')
  assert.equal(analyze('如何安装模组').kind, '使用求助')
  assert.equal(analyze('希望面板支持夜间模式').kind, '功能建议')
})

test('skips small talk, invitations, resolved threads and unrelated questions', () => {
  for (const text of [undefined, null, 2, {}, '', '你好', '谢谢大佬', '有人吗？', '今天约几点？',
    '天气怎么样', 'https://example.com/?error=mod', '邀请码：abcd1234', '这是我的微信号 test_001',
    'Steam 登录失败，已解决', 'mod 更新成功了', '今天玩星露谷真开心', 'Docker 已安装']) {
    assert.equal(analyze(text), null, String(text))
  }
})

test('never copies chat identities, private fields or free-form text into structured analysis', () => {
  const msg = '<@!ABC123> 王五说 我的存档上传失败，玩家叫特别的名字 手机 13612345678，密码:pass-word'
  const summary = analyze(msg)
  assert.equal(summary?.topic, 'save-import-error')
  assert.doesNotMatch(JSON.stringify(summary), /ABC123|王五|特别的名字|13612345678|pass-word/)
  assert.deepEqual(summary, analyze('存档上传失败'))
})

test('masks marked secrets and addresses in operator notes', () => {
  const inputs = [
    ['部署环境 https://private.example/path，密码: ExamplePassword', 'ExamplePassword'],
    ['链接 https://private.example/path,token: ExampleToken', 'ExampleToken'],
    ['www.example.org;OpenID: ExampleMember', 'ExampleMember'],
    ['【管理员】小明：有个问题', '小明'], ['联系方式 手机 13555559999', '13555559999'],
    ['密码: A;B!*C:token', 'B!*C'], ['token: firstpart,secondpart', 'secondpart'],
    ['密码是 P@ssword42!', 'P@ssword42'], ['token = abc-def', 'abc-def'], ['令牌: ABC-D', 'ABC-D'],
    ['邀请码 5RFGHE', '5RFGHE'], ['验证码：938214', '938214'], ['OpenID: qq_user_1', 'qq_user_1'],
    ['Authorization: Bearer sensitiveToken', 'sensitiveToken'], ['AppSecret=topsecret', 'topsecret'],
    ['QQ号 123456789', '123456789'], ['电话+86 135-9999-8888', '9999'], ['微信号是 hello_409', 'hello_409'],
    ['<@!Me007> 测试', 'Me007'], ['@张三 测试', '张三'], ['昵称：张三', '张三'],
    ['alice@example.com', 'alice'], ['2001:db8::face', 'face'], ['192.168.0.30:8090', '192.168'],
    ['https://account:token@example.com/path?a=b', 'path'], ['api.example.org/private', 'example.org'],
    ['Steam 登录失败，我的 ID 是 76561198000000000', '76561198'],
  ]
  for (const [value, secret] of inputs) {
    assert.ok(!redact(value).includes(secret), value)
  }
})

test('handles irregular input and bounds work', () => {
  assert.equal(redact(null), '')
  assert.ok(redact('a'.repeat(100_000)).length <= 4000)
  assert.equal(analyze('Ｓｔｅａｍ\u200b登录失败')?.topic, 'steam-auth-error')
})
