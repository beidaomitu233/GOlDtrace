金迹 GoldTrace · 本地接入指南

本机地址为 http://127.0.0.1:4321/api/v1
在「开放平台 → 管理密钥」为每个应用单独创建密钥。密钥仅展示一次。
写入时发送以下请求头

Authorization: Bearer <密钥>
Content-Type: application/json

读取历史数据
GET /history?from=2026-12-01&to=2026-12-21

日期参数可省略。series 按品种返回 [日期, 收盘价, 来源] 数组，升序排列。
events 为区间事件，points 为区间关键点，chains 为相交的传导链，changes 为累计写入条数。

写入或修订日线
POST /prices
{"symbol":"GC","date":"2026-12-21","close":3635.9,"source":"Yahoo Finance"}

品种和日期共同确定一条记录。使用对应市场的交易日。
GC  COMEX 黄金期货，美元/盎司
SH  上海金午盘基准，元/克
DX  美元指数，点
TN  美国十年期国债收益率，5.01 表示 5.01%
SI  COMEX 白银期货，美元/盎司
FX  美元兑人民币，元/美元

添加新闻或修订事件
POST /events
{"id":"dot-example-01","date":"2026-12-21","region":"国际","category":"市场解读","title":"事件标题","summary":"摘要与影响路径","source":"来源名称","url":"https://example.com/article","weight":80}

id 使用字母、数字、点、短横线或下划线。同一 id 再次写入会替换整条记录。
region 可用 国际、国内
category 可用 央行政策、经济数据、地缘局势、资金流向、黄金需求、市场解读
weight 为可选的图表展示优先级，整数 1 至 100。time 可填 ISO 8601 发布时间。


读取更新任务
GET /work
返回 latest 各品种末日、recent 最近阶段、coverage 覆盖数量和 pending 待补关键点。
单日绝对涨跌幅达到 2% 或收盘价在前后各 10 个交易日内最高、最低时入选。
pending 包括缺链、缺少关键日解读和最近节点超过 3 个自然日的关键点。按两市各自交易日计算。

读取事件链与全部关联节点
GET /chains?date=2026-01-30
GET /chains?id=atlas-260129
按日期读取时返回覆盖该日的所有链。steps 引用 events 数组中的 id，包含跨区间背景和后续。

写入或修订传导链
POST /chains
{
  "id":"sample-sge-2602",
  "version":0,
  "from":"2026-02-03",
  "to":"2026-02-04",
  "topic":"交易风控",
  "title":"上金所调整黄金延期合约保证金",
  "summary":"公告确定了调整幅度，次日清算起相同仓位需要更多保证金。",
  "symbol":"SH",
  "highlights":[
    {"date":"2026-02-04","eventIds":["sge-10007187","sge-effective-10007187"],"note":"昨日已公布安排，今日午盘定价后才到清算执行时间。"}
  ],
  "steps":[
    {"eventId":"sge-10007187","stage":"政策发布","track":"国内","note":"上金所预告调整比例与执行时间。"},
    {"eventId":"sge-effective-10007187","stage":"按期执行","track":"国内","note":"收盘清算起从16%调至17%，提高维持仓位所需资金。"}
  ]
}

from 和 to 为复盘适用日期，含首尾。symbol 可选 GC、SH，省略时两市可见。
steps 按日期升序，2 至 80 个不同事件，至少一个在适用区间内。track 可选 国内、国际。
highlights 保存关键日解读，每日一条，日期在适用区间内，eventIds 引用本链一个或多个节点。note 最多 800 字。
更新时省略 highlights 将保留原有解读。传入数组将整体替换，提交前合并旧记录。

paths 保存图表上并排展示的影响路径。每条写 name、note 和按日期升序排列的 eventIds。至少一个编号来自本链 steps，其余可直接引用事件数据库的记录。每条复盘最多 16 条路径，名称最多 24 字，说明最多 320 字。修订时省略 paths 会保留原记录。GET /chains?id=atlas-241117 可查看完整样例。

{"name":"黎以停火","note":"停火预期先改变避险仓位，正式停火随后生效。","eventIds":["review-2024-11-25","boc-t20241126_25207467.html","geo-leb-241127"]}
stage 可用 政策发布、按期执行、突发事件、后续进展、预期转向、市场反应、数据披露、风险应对、同期背景。
新链 version 为 0，更新时使用 GET /chains 返回的当前版本，提交整条链。成功后版本加一。
修订事件时保留原始日期与编号，涉及措辞或事实更正时同步修订引用该事件的链摘要和节点说明。

推荐使用单事务写入
POST /daily
{"prices":[],"events":[],"chains":[],"reviews":[]}

依次处理四个数组，可省略无更新的数组。支持引用同批新增的事件。所有写入接口均需密钥。
批次合计 1 至 500 条，最多 500000 个字符。任一记录失败则全部回滚。
成功返回 200 和写入记录，参数错误 400，密钥无效 401，版本或日期冲突 409。
密钥仅保存在本机环境变量 GOLD_API_KEY 中，禁止写入 JSON、网页或运行日志。

本机示例
node scripts/daily.mjs scripts/example.json
此命令只预检。示例为既有案例，用于检查接入，不执行写入。
新建经核对的 daily.json 后，使用 node scripts/daily.mjs daily.json --apply 提交。

每日采集与整理指南见 http://127.0.0.1:4321/daily.md
服务信任本机用户，只监听回环地址。远程应用需要在看板电脑上运行本地接入程序。

分类资料库
GET /catalog?topic=俄乌局势&actor=欧盟&recordType=重点事件&limit=50&offset=0
可组合使用 topic、actor、action、arc、phase、thread、recordType、from、to、q。返回 total、limit、offset、events，每页最多 200 条。q 为文字检索。

写入事件时可以补充以下字段
{"topic":"俄乌局势","actors":["欧盟","俄罗斯"],"action":"能源限制","recordType":"重点事件","thread":"欧盟对俄制裁与能源限制","related":["geo-eu-261217"]}

topic、recordType、action 各至多 30 字，thread 至多 80 字。actors 与 related 各最多 30 项。related 引用已入库或本批前面已写入的事件，日期不得晚于当前事件。thread 用于浏览前后节点，related 用于标出前序事件。无需写入行情即可单独添加资料。
GET /catalog?arc=俄乌战线&thread=库尔斯克跨境战事

续写已有主线时复用 arc 和 thread。phase 为阶段名，最多 48 字。新阶段用 phaseNote 概述变化，最多 320 字。linkNotes 按前序事件编号附上关联说明，每条最多 300 字。示例字段取自已有记录。

{"arc":"俄乌战线","phase":"库尔斯克攻防逆转","thread":"库尔斯克跨境战事","related":["ruaid241028"],"linkNotes":{"ruaid241028":"此前北约确认部署，乌方随后报告交战中的俘获情况。"}}

本机预览只读。更新与密钥管理均从 4321 本机维护端进行。

自动关联与预测

完整 GET /history 返回 analogs。每个事件编号对应最多六条更早的匹配项，id 指向历史事件，why 保存匹配依据。看板自动选取最多三条有基准行情的记录叠加。
GET /predictions 返回 records、history、latest。records 包含预测快照、实际结果、人工反馈、复盘及权重。history 独立存放行情模拟。网站隐藏人工标记与外部模型。
GET /work 的 reviews 列出待复核记录，含 from、to、search、leads 和 eventIds。提交示例使用 POST /daily

{"reviews":[{"id":"gc-2026-12-21","target":"2026-12-22","summary":"核实后的偏差归因与后续观察。","eventIds":["已核实的来源事件编号"]}]}

id 与 target 分别取任务 id 和 to。每次引用 1 至 12 条 from 至 to 内的来源事件，支持同批新增。数据修订或重复提交返回 409。人工标记由本机看板单独处理。

