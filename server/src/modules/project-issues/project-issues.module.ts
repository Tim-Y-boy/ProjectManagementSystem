import { Module } from '@nestjs/common';
import { ProjectIssuesService } from './project-issues.service';
import { ProjectIssuesController } from './project-issues.controller';
import { ClosuresModule } from '../closures/closures.module';
@Module({imports:[ClosuresModule],providers:[ProjectIssuesService],controllers:[ProjectIssuesController],exports:[ProjectIssuesService]})
export class ProjectIssuesModule {}
