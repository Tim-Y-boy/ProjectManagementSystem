import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/current-user.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtPayload } from '../auth/types';
import { ProjectIssuesService } from './project-issues.service';
@Controller('project-issues')
@UseGuards(JwtAuthGuard,RolesGuard)
export class ProjectIssuesController {
  constructor(private readonly issues:ProjectIssuesService){}
  @Get() list(@CurrentUser() u:JwtPayload){return this.issues.list(u)}
  @Get('options') options(@CurrentUser() u:JwtPayload){return this.issues.options(u)}
  @Get('unread') unread(@CurrentUser() u:JwtPayload){return this.issues.unread(u)}
  @Get(':id') detail(@CurrentUser() u:JwtPayload,@Param('id') id:string){return this.issues.detail(u,id)}
  @Post() create(@CurrentUser() u:JwtPayload,@Body() b:any){return this.issues.create(u,b)}
  @Post(':id/actions') act(@CurrentUser() u:JwtPayload,@Param('id') id:string,@Body() b:any){return this.issues.act(u,id,b)}
  @Post(':id/read') markRead(@CurrentUser() u:JwtPayload,@Param('id') id:string,@Body() b:any){return this.issues.markRead(u,id,b?.throughCommentId)}
  @Post(':id/comments/:commentId/delete')
  deleteComment(@CurrentUser() u:JwtPayload,@Param('id') issueId:string,@Param('commentId') commentId:string) {
    return this.issues.deleteComment(u,issueId,commentId);
  }
}
