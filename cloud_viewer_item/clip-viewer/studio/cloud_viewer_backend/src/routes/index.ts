/**
 * 路由注册
 *
 * 将所有路由按功能拆分到独立的 Router 实例，
 * 由 createRouter 统一组装并返回。
 */

import { Router } from 'express'

import { BosService } from '../bos/BosService.js'
import { DownloadService } from '../services/DownloadService.js'
import { InspectController } from '../controllers/InspectController.js'
import { DownloadController } from '../controllers/DownloadController.js'
import { TaskController, DatasetController, HealthController } from '../controllers/MiscController.js'
import { ClipController } from '../controllers/ClipController.js'
import { LabelController } from '../controllers/LabelController.js'
import { FileTreeController } from '../controllers/FileTreeController.js'
import { AdminController } from '../controllers/AdminController.js'
import { createClipSource } from '../clip/createClipSource.js'
import { LabelSource } from '../clip/labelSource.js'

export interface RouterDependencies {
  bosService: BosService
  downloadService: DownloadService
}

export function createRouter(deps: RouterDependencies): Router {
  const router = Router()

  // 控制器实例化
  const inspectController = new InspectController(deps.bosService)
  const downloadController = new DownloadController(deps.downloadService)
  const clipController = new ClipController(createClipSource)
  const labelController = new LabelController(new LabelSource())
  const fileTreeController = new FileTreeController(deps.bosService)
  const taskController = new TaskController()
  const datasetController = new DatasetController()
  const healthController = new HealthController()
  const adminController = new AdminController()

  // 健康检查
  router.get('/health', healthController.check)

  // ---------------------------------------------------------------------
  // Clip v2 数据源
  // ---------------------------------------------------------------------
  router.post('/v2/clips/versions', clipController.listVersions)
  router.post('/v2/clips/profiles', clipController.listProfiles)
  router.post('/v2/clips/index', clipController.getIndex)
  router.get('/v2/clips/member', clipController.getMember)
  router.post('/v2/clips/members', clipController.postMembers)

  // label 数据源（raw → 索引；bos 路径直取成员）
  router.post('/v2/label/index', labelController.getIndex)
  router.get('/v2/label/member', labelController.getMember)
  router.post('/v2/label/members', labelController.postMembers)

  // 物理文件树（浏览 / 预览 / 下载）
  router.get('/v2/clips/tree', fileTreeController.getTree)
  router.get('/v2/clips/file', fileTreeController.getFile)

  // 探测 BOS 目录
  router.get('/inspect', inspectController.inspect)

  // 下载任务
  router.post('/download', downloadController.startDownload)
  router.get('/download/:taskId/status', downloadController.getStatus)
  router.post('/download/:taskId/cancel', downloadController.cancel)

  // 任务列表
  router.get('/tasks', taskController.listTasks)

  // 数据集列表（从 DOWNLOAD_DIR 扫描，用于下载任务管理）
  router.get('/datasets', datasetController.listDatasets)

  // ---------------------------------------------------------------------
  // admin API 网关代理（标签树）
  // ---------------------------------------------------------------------
  router.post('/admin/tag-tree/nodes', adminController.proxyTagTreeNodes)
  router.post('/admin/tag-tree/tags/page', adminController.proxyTagTreeTagsPage)

  return router
}
