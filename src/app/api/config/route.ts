import { NextResponse } from 'next/server';
import { isGoogleAuthConfigured } from '@/lib/auth';
import { getAllowedDriveFileId } from '@/lib/googleDrive';

export async function GET() {
  return NextResponse.json({
    googleAuthConfigured: isGoogleAuthConfigured(),
    driveFileConfigured: Boolean(getAllowedDriveFileId()),
  });
}
