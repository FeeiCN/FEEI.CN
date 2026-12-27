export const actors = [
  {name: '网络犯罪团伙', focus: ['支付', '统一身份', '主机'], icon: 'wallet-icon', goal: '盗取资金或勒索', loss: '资金损失、停业', check: '一笔款付给了新账户，谁能独立核实收款人？如果支付服务停了，还有哪些订单等着处理？', example: '资金窃取'},
  {name: '商业间谍', focus: ['研发发布', '数据库', '云平台'], icon: 'eye-icon', goal: '获取竞争情报', loss: '图纸、报价外泄', check: '报价单从业务系统转到工单和网盘后，谁还能下载？项目结束后权限是否同时收回？', example: '数据外传'},
  {name: '内部人员', focus: ['会员', '数据库', '运维管理'], icon: 'user-icon', goal: '滥用职权获利', loss: '客户隐私受损', check: '员工有权查会员资料，能否用经办工单解释这一次查询？授权范围是否随岗位调整？', example: '内部人员威胁'},
  {name: '黑灰产', focus: ['营销', '会员', '订单'], icon: 'cart-icon', goal: '套取平台补贴', loss: '活动预算被挤占', check: '同一位新客从多个渠道参加活动，最终拿到了几份补贴？用结算流水核实真实支出。', example: '业务安全攻击'},
  {name: '国家级攻击者', focus: ['研发发布', '统一身份', '运维管理'], icon: 'world-icon', goal: '收集战略情报', loss: '关键资料外泄', check: '重要资料由哪些单位共同处理？发生异常后，能否从不同系统的独立记录还原实际访问范围？', example: '数据窃取与数据破坏'},
] as const;

export const layers = [
  {name: '客户端', icon: 'globe-icon', nodes: ['App', '小程序', '浏览器']},
  {name: '接入', icon: 'router-icon', nodes: ['DNS', 'CDN', 'API 网关']},
  {name: '业务', icon: 'cart-icon', nodes: ['会员', '订单', '支付', '营销']},
  {name: '数据', icon: 'layers-icon', nodes: ['数据库', '缓存', '消息队列']},
  {name: '运行环境', icon: 'cloud-1-icon', nodes: ['主机', '容器', '云平台']},
] as const;
export const support = ['研发发布', '统一身份', '运维管理'] as const;
export const assets = ['身份', '数据', '资金', '服务', '软件与设备'] as const;
export const phases = ['接触入口', '权限变化', '业务影响', '发现与恢复'] as const;

export type Actor = typeof actors[number]['name'];
export type System = typeof layers[number]['nodes'][number] | typeof support[number];
export type Asset = typeof assets[number];
export type Phase = typeof phases[number];

export const checks: Record<System, string> = {
  App: '用户切换账号后，本地缓存里的上一位用户的订单还能打开吗？',
  小程序: '小程序里领到的券回到 App 后，能确认两个账号属于同一位会员吗？',
  浏览器: '活动页要读取会员资料，浏览器把响应交给了哪个网站？',
  DNS: '解析服务不可用时，还有哪些正常运转的系统会一起失去入口？',
  CDN: '同一个地址返回不同会员的内容时，缓存能把两个人的响应分开吗？',
  'API 网关': '网关认出了登录者，订单服务有没有再核对订单归属？',
  会员: '号码换了主人，原会员的地址、订单和积分会跟着转移吗？',
  订单: '同一笔退款在超时后重试，订单和资金流水还能对上吗？',
  支付: '审批人看到的收款方和银行实际收到的指令一致吗？',
  营销: '同一份拉新预算由多个渠道共用，跨渠道重复领券怎么发现？',
  数据库: '一笔正常查询需要哪几张表？同一个服务还能读到哪些无关资料？',
  缓存: '账号失效后，旧的缓存结果和会话还会被其他服务接受多久？',
  消息队列: '付款通知重复送达，履约系统会不会发两次货？',
  主机: '一台终端离线，会影响哪些共享业务？恢复后如何核对积压任务？',
  容器: '一个服务异常时，其他租户的配置、数据和计算资源是否仍然隔离？',
  云平台: '团队撤销员工权限后，以服务身份运行的自动任务还能读哪些资料？',
  研发发布: '用户安装的版本能追溯到审核通过的代码和依赖吗？',
  统一身份: '一个账号被停用后，已签发的会话和第三方授权是否同时失效？',
  运维管理: '谁能变更生产配置？发生异常后，还能从哪份独立记录核实改动？',
};


export const targets = [
  ['业务', '支付 · 营销 · 供应链'],
  ['产品功能', '登录 · 领券 · 退款'],
  ['应用系统', 'Web · App · API'],
  ['数据', '数据库 · 缓存 · 文件'],
  ['基础设施', '网络 · 主机 · 云平台'],
  ['研发与运维', '构建 · 发布 · 运维'],
  ['人员与身份', '员工 · 账号 · 合作方'],
] as const;
export const losses = [
  '资金损失', '业务欺诈', '业务中断', '数据泄露', '数据篡改', '商业秘密泄露',
  '身份冒用', '权限失控', '声誉受损', '合规风险', '人身与物理安全',
] as const;
export type Target = typeof targets[number][0];
export type Loss = typeof losses[number];
