import { NextResponse } from 'next/server';
import { isGoogleAuthConfigured } from '@/lib/auth';

export async function GET() {
  return NextResponse.json({
    googleAuthConfigured: isGoogleAuthConfigured(),
    defaultDriveFileIdConfigured: Boolean(process.env.GOOGLE_DRIVE_FILE_ID),
  });
}
