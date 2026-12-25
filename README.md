# ClassPilot · 学委点名、课表协同与智能学习工作台

![CI](https://github.com/yunyiyi713/class-pilot/actions/workflows/ci.yml/badge.svg)
![Deploy](https://github.com/yunyiyi713/class-pilot/actions/workflows/deploy.yml/badge.svg)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-10b981)
![Local-First](https://img.shields.io/badge/architecture-Local--First-2563eb)

面向高校学委与软件工程同学的纯前端 **Local-First** 课堂效率工作台：手机单手即可完成线下点名，支持多格式课表导入与零后端短链接分发，并将考勤异常与课堂重点闭环衔接到艾宾浩斯复习与 DDL 管理。

**在线演示**：https://yunyiyi713.github.io/class-pilot/

## 核心创新点

1. **零依赖原生 Excel (.xlsx) 多工作表引擎**  
   纯 JS 手写 IEEE CRC32 + ZIP Store 打包 + OOXML `inlineStr`，一键导出包含「本次点名明细」「本课历次矩阵」「全班考勤汇总」3 个工作表的标准 `.xlsx` 文件，Excel / WPS 直接打开发送老师或辅导员。
2. **双引擎图片智能识别（课表 + 花名册）**  
   支持上传、拖拽或 `Ctrl+V` 粘贴截图；可选 BYOK 视觉大模型（智谱 GLM-4V / 通义 Qwen-VL / OpenAI 兼容，Key 仅存本地浏览器）或免 Key 本地 `tesseract.js` OCR 兜底，并带可逐行编辑校对表格。
3. **时间感知课表驱动（Schedule-Driven Entry）**  
   打开首页即按当前星期与时刻自动识别「正在上课 / 下一节课程」，一键直达对应课程点名、绑定番茄钟或记录课堂难点。
4. **可解释加权公平抽点（Explainable Weighted Picker）**  
   支持三种抽点策略（公平均衡 / 重点复查 / 完全随机），无放回抽取并实时展示抽中权重与原因，兼顾课堂公平与考勤督促。
5. **零后端压缩分享协议（Zero-Backend Share Protocol）**  
   基于浏览器原生 `CompressionStream('deflate-raw')` 与 Base64URL，将课表与未完成 DDL 压缩编码进 URL `#share=...`；无服务端即可发到班级群一键合并或替换导入。
6. **考勤 - 闪卡艾宾浩斯双闭环 + GPA 保分反推**  
   缺勤/请假同学可一键生成补学闪卡进入 `[1, 2, 4, 7, 15]` 天主动回忆队列；内置 4.0 / 5.0 制加权 GPA 计算与期末保分反推器。

## 功能模块

- **今日驾驶舱**：实时识别当前/下一节课程、今日时间线、出勤率与累计专注时长总览、快速记录课堂重点。
- **线下快速点名**：移动端单手大热区（`44px`）状态按钮、一键全员标到、可解释加权抽点、图片识名单与花名册批量导入、复制微信/QQ 群考勤通报、导出 **3 工作表 `.xlsx`** 与 UTF-8 BOM CSV。
- **课表协同**：周课表可视化与增改删、**图片智能识课表**、`.ics` / `.csv` / `.json` 文件与教务文本导入、URL 压缩短链接分享、整库 JSON 备份与恢复。
- **专注学习**：课程绑定番茄钟（25/45 分钟）、**闪卡主动回忆自测（翻看答案 + 艾宾浩斯队列）**、**GPA 绩点与期末保分反推器**、课程 DDL 作业清单与群提醒文案。
- **主题与体验**：清爽学院风浅色 / 夜间护眼暗色双主题，无 `alert` / `confirm` / `prompt` 弹窗，全流程非阻塞 Toast 与原生 `<dialog>` 交互。

## 目录结构

```text
E:\class-pilot\
├── index.html                  # 单页入口（零外部 CDN/字体依赖）
├── styles/main.css             # Mobile-First 响应式样式与双主题变量
├── src/
│   ├── app.js                  # 路由、主题与 #share=... 自动解析导入
│   ├── core/                   # 四个纯函数核心引擎（100% Node 可测）
│   │   ├── scheduleParser.js   # .ics/.csv/.json/文本解析与当前课程计算
│   │   ├── attendanceEngine.js # 统计、可解释加权抽点、通报与 CSV 导出
│   │   ├── shareCodec.js       # 原生 CompressionStream 分享编解码
│   │   └── studyEngine.js      # 艾宾浩斯复习调度与 DDL 紧急度排序
│   ├── state/                  # Local-First 状态存储与示例数据
│   └── ui/                     # 四大视图与 Toast/剪贴板工具
├── tests/                      # 基于 node:test 的单元测试
├── scripts/dev-server.js       # 零依赖本地静态服务器
└── .github/workflows/          # CI 单元测试与 GitHub Pages 自动部署
```

## 本地运行与测试

环境要求：Node.js `>= 20`（运行零第三方依赖）。

```bash
# 运行全部核心模块单元测试
node --test tests/*.test.js

# 启动本地静态开发服务器（默认 http://127.0.0.1:4173）
node scripts/dev-server.js
```

## 开源说明

本项目采用原生 ES Module 与浏览器标准 Web API 构建，不依赖任何构建器或运行时 npm 包，确保在 GitHub Pages 与离线环境下均稳定可用。
