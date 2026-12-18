import { CostService } from '../repair/cost.service'
import { RepairController } from '../repair/repair.controller'
import { Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { VisionModule } from '../vision/vision.module'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'

@Module({
  imports: [StorageModule, VisionModule],
  controllers: [ReportsController, RepairController],
  providers: [ReportsService, CostService],
})
export class ReportsModule {}
