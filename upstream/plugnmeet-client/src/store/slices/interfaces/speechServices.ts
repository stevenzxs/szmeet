export type SpeechSubtitleTypes = 'interim' | 'final';
export const SELECTED_SUBTITLE_LANG_KEY = 'selectedSubtitleLang';

export interface TextWithInfo {
  id: string;
  time: string;
  from: string;
  text: string;
}

export interface ISpeechServices {
  selectedSubtitleLang: string;
  subtitleFontSize: number;
  interimText?: TextWithInfo;
  finalText?: TextWithInfo;
  lastFinalTexts: TextWithInfo[];
  /**
   * 本机字幕显示开关（TC-MI-009）：仅控制本机实时字幕、字幕历史入口与
   * `.speechService` 的显示/隐藏，不调用后端 stop_transcription/start_transcription。
   */
  showLocalSubtitles: boolean;
}

export interface ISpeechSubtitleText {
  type: SpeechSubtitleTypes;
  result: TextWithInfo;
}

export type SpeechTextBroadcastFormat = {
  type: SpeechSubtitleTypes;
  from: string;
  result: { [k: string]: string };
};
