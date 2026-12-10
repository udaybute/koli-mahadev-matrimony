import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByMobileHash(mobileHash: string) {
    return this.prisma.appUser.findUnique({
      where: { mobileHash },
      select: { id: true, status: true },
    });
  }
}
