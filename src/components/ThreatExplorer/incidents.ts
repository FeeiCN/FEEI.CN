type Step = {
  label: string;
  icon: string;
  topic: string;
  evidence: [method: string, technique: string | null, target: string, impact: string];
  fact: string;
  control: string;
  outcome: string;
  protectedLabel: string;
  remaining: string;
};

export const incidents: {name: string; source: string; href: string; context: string; question: string; steps: Step[]}[] = [
  {
    name: '征信数据泄露', source: 'Equifax', href: '/equifax-breach',
    context: '外部入侵者窃取征信资料',
    question: '门户只需要访问 3 个数据库，为什么另外 48 个库也受了牵连？',
    steps: [
      {
        label: '门户失守', icon: 'globe-icon', topic: '暴露服务漏洞利用',
        evidence: ['应用漏洞利用', '组件漏洞利用', '信用争议门户', '门户失守'],
        fact: '外部入侵者利用未修复的组件漏洞进入信用争议门户。安全团队发过通知，扫描却漏掉了部署组件的子目录。',
        protectedLabel: '漏洞已修复', remaining: '仍需隔离其他凭据',
        control: '修复线上组件', outcome: '若事前修复了实际运行的版本，这次入侵的入口就会关闭。其他业务的凭据仍暴露在门户服务器上。',
      },
      {
        label: '凭据暴露', icon: 'lock-icon', topic: '账号与凭证攻击',
        evidence: ['凭据暴露', null, '共享目录', '其他系统密码可见'],
        fact: '门户服务器能读取共享目录里其他系统的明文密码。仅核对门户账号的权限，会漏掉这些额外身份。',
        protectedLabel: '共享凭据隔离', remaining: '门户自身权限仍在',
        control: '隔离不同业务的凭据', outcome: '门户仍可能失守，但入侵者无法从这个共享目录取得其他业务的身份。原本就能读取的资料仍有风险。',
      },
      {
        label: '跨库访问', icon: 'layers-icon', topic: '数据窃取与数据破坏',
        evidence: ['数据窃取与篡改', '跨库越权读取', '征信数据库', '额外 48 个库被访问'],
        fact: '数据库之间缺少隔离，入侵者访问了另外 48 个数据库。流量检查证书过期，也让异常更晚才被发现。',
        protectedLabel: '限定可访问库', remaining: '仍要核对原库的读取记录',
        control: '限制数据库访问范围', outcome: '若数据库只接受指定业务的连接，便能限制跨库访问。还需逐条核对原有 3 个库中哪些记录被读取。',
      },
    ],
  },
  {
    name: '银行异常付款', source: '开曼国家银行', href: '/robbing-banks',
    context: '入侵者冒用员工身份转账',
    question: '付款需要创建、验证和授权，为什么一个人也能完成？',
    steps: [
      {
        label: '终端受控', icon: 'terminal-icon', topic: '木马rat-与恶意软件',
        evidence: ['软件与设备入侵', null, '员工终端', '电汇操作被观察'],
        fact: '入侵者观察员工怎样处理电汇。判断一笔转账是否出自员工本人，需要把付款记录和终端活动放在一起看。',
        protectedLabel: '付款终端隔离', remaining: '管理权限仍需独立核实',
        control: '隔离付款终端', outcome: '普通办公环境失守后，付款操作仍可保持独立。还要单独核查能够管理付款终端的身份。',
      },
      {
        label: '身份冒用', icon: 'users-icon', topic: '账号与凭证攻击',
        evidence: ['身份与权限滥用', '冒用审批身份', '三种审批角色', '复核失去独立性'],
        fact: '入侵者取得了三种角色的身份凭据。审批日志里出现三个账号，实际操作的人却只有一个。',
        protectedLabel: '独立设备确认', remaining: '仍需核实本人的付款意愿',
        control: '独立确认审批人', outcome: '若复核人需在独立设备上确认当笔交易，只掌握账号凭据就无法代为完成审批。仍要防止本人被误导。',
      },
      {
        label: '提交付款', icon: 'wallet-icon', topic: '资金窃取',
        evidence: ['业务流程滥用', '冒用审批身份', '银行付款流程', '未经授权的付款被提交'],
        fact: '入侵者按正常流程提交了未经授权的付款，部分遭到拒绝。要核实损失，还得看银行回执和最终到账情况。',
        protectedLabel: '暂停异常放款', remaining: '已付资金仍要追查',
        control: '放款前复核收款人', outcome: '若放款前独立比对获批账户与实际收款账户，发现差异便可暂停交易。已经到账的款项需要另行追查。',
      },
    ],
  },
  {
    name: '医疗服务中断', source: 'WannaCry 与 NHS', href: '/wannacry-nhs-incident',
    context: '勒索蠕虫自动传播，医院未必是特定目标',
    question: '医生的电脑还能用，为什么仍要取消病人的预约？',
    steps: [
      {
        label: '蠕虫传播', icon: 'router-icon', topic: '基础通用高危漏洞',
        evidence: ['软件与设备入侵', '蠕虫传播', '未修复的设备', '多台设备受到影响'],
        fact: '蠕虫在未修复的设备间自动传播。医院受到影响，单凭这一点还不能认定对方专门挑选了医院。',
        protectedLabel: '旧设备隔离', remaining: '隔离本身可能中断诊疗',
        control: '修复或隔离旧设备', outcome: '隔离可以限制蠕虫传播，但旧设备依赖的影像和检验服务可能同时中断，需要事先验证替代流程。',
      },
      {
        label: '系统停用', icon: 'cpu-icon', topic: '勒索软件',
        evidence: ['服务干扰与破坏', '勒索软件加密', '医院共享服务', '部分机构无法获取结果'],
        fact: '部分设备被锁，部分机构主动断网。多家医院共用同一服务时，未感染的机构也可能取不到检查结果。',
        protectedLabel: '离线病历可用', remaining: '新增报告仍待传递',
        control: '保留独立的只读资料', outcome: '若有经授权、足够新的离线副本，医生仍可查到部分病历。停机期间新增的检验结果需要另外传递。',
      },
      {
        label: '预约取消', icon: 'scan-heart-icon', topic: '勒索软件',
        evidence: ['服务干扰与破坏', null, '门诊预约', '预约取消'],
        fact: '英格兰 NHS 确认取消了 6,912 次预约，估算总数超过 19,000 次。恢复网络后，仍需核对哪些患者没能按时就诊。',
        protectedLabel: '备用登记启用', remaining: '未完成检查仍需补做',
        control: '启用备用登记流程', outcome: '纸质登记能帮助追踪待办，不能代替所有检查。恢复后要逐人核实预约、报告和转诊去向。',
      },
    ],
  },
  {
    name: '客户会话被盗', source: 'Okta', href: '/okta-support-session-theft-incident',
    context: '攻击者借客服资料冒用客户身份',
    question: '客户只是上传了排障附件，为什么有人能以客户的身份操作？',
    steps: [
      {
        label: '账号失陷', icon: 'user-icon', topic: '云-iam-与-saas-授权攻击',
        evidence: ['身份与权限滥用', '被盗账号冒用', '客服服务账号', '跨客户访问附件'],
        fact: '攻击者使用被盗的服务账号访问客服系统。这个账号能读取多个客户的附件，影响超出一张工单。',
        protectedLabel: '按工单授权', remaining: '本工单资料仍有风险',
        control: '按工单限定访问', outcome: '若文件服务逐次核对工单授权，单个账号能够接触的客户范围就会缩小。已授权工单内的资料仍需保护。',
      },
      {
        label: '附件泄露', icon: 'file-description-icon', topic: '数据外传',
        evidence: ['数据窃取与篡改', '工单附件外泄', '客户排障文件', '134 家客户文件被访问'],
        fact: '134 家客户的文件被访问。从文件列表和工单打开附件，日志事件不同。调查人员起初只查了其中一类。',
        protectedLabel: '移除会话凭证', remaining: '文件内容仍可能泄露',
        control: '上传前移除会话凭证', outcome: '即使文件外泄，也无法用已移除的凭证冒用登录身份。附件中的其他业务数据仍可能泄露。',
      },
      {
        label: '会话冒用', icon: 'user-check-icon', topic: '账号与凭证攻击',
        evidence: ['身份与权限滥用', '会话劫持', '客户登录会话', '5 家客户会话被劫持'],
        fact: '其中 5 家客户的有效会话遭到劫持。文件被访问和登录身份被冒用，需要两组不同的证据。',
        protectedLabel: '撤销风险会话', remaining: '既有操作仍需核查',
        control: '撤销受影响的会话', outcome: '撤销可以停止这些会话后续的访问。还要对照审计记录，找出撤销前已经发生的配置或权限变更。',
      },
    ],
  },
];
