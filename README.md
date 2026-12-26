# 舞萌DX 收藏品查询

一个可直接部署到 GitHub Pages 的静态收藏品图鉴，参考 SaltNet 收藏品页面的 MDUI / Material 3 风格。

![收藏品页面预览](preview/collections-light.webp)

- 收录 **7,056 条**收藏品记录和 **3,436 张**离线美术资源，覆盖称号、头像、姓名框、背景、旅行伙伴、搭档六类。
- 纯静态 HTML / CSS / JavaScript，无构建步骤、无 Node 服务、无外部 CDN；字体与图片全部本地化。
- 使用 hash 路由（`#/collections`、`#/item/{category}/{id}`），所有资源均为相对路径，可直接部署在 `https://<用户名>.github.io/<仓库名>/` 子路径下。
- 收藏品说明信息按原表原文展示，不翻译、不改写。数据与美术素材版权归原权利人所有，本页面为非官方粉丝图鉴。

## 部署到 GitHub Pages

### 方式 A：只上传本目录（推荐，最省事）

1. 新建 GitHub 仓库，把**本目录内的全部内容**上传到仓库根目录，务必保留隐藏文件 `.nojekyll`。
2. 打开仓库 `Settings → Pages → Build and deployment`。
3. Source 选择 `Deploy from a branch`，Branch 选择 `main`，文件夹选择 `/ (root)`，点击 Save。
4. 等待 Pages 构建完成，访问 `https://<用户名>.github.io/<仓库名>/`。

### 方式 B：推送整个工作区（由源目录生成站点）

工作区根目录的 `.gitignore` 已排除体积很大的游戏解包目录；推送后在 Pages 设置里选择 `main` 分支的 `/docs` 目录即可。

```bash
git init
git add .
git commit -m "publish collections site"
git branch -M main
git remote add origin https://github.com/<用户名>/<仓库名>.git
git push -u origin main
```

随后在 `Settings → Pages` 选择 `Deploy from a branch → main → /docs`。

站点使用 hash 路由，不需要 `404.html` 或任何服务器重写规则。

## 更新站点

在源工作区修改 `site/` 后重新生成上传目录：

```bash
python site/tools/prepare_pages.py
```

然后提交并推送工作区（方式 B），或把更新后的 `docs/` 内容重新上传（方式 A）；GitHub Pages 会自动重新发布。
