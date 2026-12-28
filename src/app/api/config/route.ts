import { NextResponse } from 'next/server';
import { getGoogleAppId, isGoogleAuthConfigured } from '@/lib/auth';

export async function GET() {
  return NextResponse.json({
    googleAuthConfigured: isGoogleAuthConfigured(),
    googlePickerConfigured: Boolean(
      process.env.GOOGLE_API_KEY?.trim() && getGoogleAppId(),
    ),
    defaultDriveFileConfigured: Boolean(process.env.GOOGLE_DRIVE_FILE_ID?.trim()),
  });
}
