// Standalone simulator harness for the exact audio implementation linked into Tauri.
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <UIKit/UIKit.h>
#include <cmath>
extern "C" char *aeris_audio_command(const char *json);
extern "C" void aeris_audio_free(char *value);
static NSDictionary *latest;
extern "C" void aeris_audio_state(const char *json) {
  latest = [NSJSONSerialization JSONObjectWithData:[[NSString stringWithUTF8String:json]
                                                       dataUsingEncoding:NSUTF8StringEncoding]
                                           options:0
                                             error:nil];
}
static NSDictionary *rawCommand(const char *json) {
  char *result = aeris_audio_command(json);
  if (!result)
    return @{@"error" : @"Missing native response"};
  NSDictionary *response =
      [NSJSONSerialization JSONObjectWithData:[[NSString stringWithUTF8String:result]
                                                  dataUsingEncoding:NSUTF8StringEncoding]
                                      options:0
                                        error:nil];
  aeris_audio_free(result);
  return response;
}
static NSDictionary *command(NSString *action, NSDictionary *payload = @{}) {
  NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"action" : action, @"payload" : payload}
                                                 options:0
                                                   error:nil];
  NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  char *result = aeris_audio_command(json.UTF8String);
  NSDictionary *snapshot =
      [NSJSONSerialization JSONObjectWithData:[[NSString stringWithUTF8String:result]
                                                  dataUsingEncoding:NSUTF8StringEncoding]
                                      options:0
                                        error:nil];
  aeris_audio_free(result);
  return snapshot;
}
static NSString *documents;
static NSMutableArray *steps;
static void finish(NSDictionary *result) {
  [NSJSONSerialization dataWithJSONObject:result options:NSJSONWritingPrettyPrinted error:nil];
  [[NSJSONSerialization dataWithJSONObject:result options:NSJSONWritingPrettyPrinted error:nil]
      writeToFile:[documents stringByAppendingPathComponent:@"result.json"]
       atomically:YES];
  command(@"stop");
}
static BOOL check(BOOL condition, NSString *name) {
  if (!condition) {
    finish(@{@"error" : name, @"steps" : steps ?: @[]});
    return NO;
  }
  [steps addObject:name];
  return YES;
}
static void after(double delay, void (^block)(void)) {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delay * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), block);
}
static void interruption(BOOL began, BOOL resume) {
  NSMutableDictionary *info = [@{
    AVAudioSessionInterruptionTypeKey :
        @(began ? AVAudioSessionInterruptionTypeBegan : AVAudioSessionInterruptionTypeEnded)
  } mutableCopy];
  if (resume)
    info[AVAudioSessionInterruptionOptionKey] = @(AVAudioSessionInterruptionOptionShouldResume);
  [NSNotificationCenter.defaultCenter postNotificationName:AVAudioSessionInterruptionNotification
                                                    object:AVAudioSession.sharedInstance
                                                  userInfo:info];
}
static void checkInterruptionPolicy(void (^done)(void)) {
  interruption(YES, NO);
  after(0.05, ^{
    command(@"pause");
    interruption(NO, YES);
    after(0.05, ^{
      if (!check(![command(@"state")[@"isPlaying"] boolValue],
                 @"explicit pause prevents interruption auto-resume"))
        return;
      command(@"play");
      interruption(YES, NO);
      after(0.05, ^{
        interruption(NO, NO);
        after(0.05, ^{
          interruption(NO, YES);
          after(0.05, ^{
            if (!check(![command(@"state")[@"isPlaying"] boolValue],
                       @"ended interruption always clears stale resume intent"))
              return;
            command(@"play");
            interruption(YES, NO);
            after(0.05, ^{
              [NSNotificationCenter.defaultCenter
                  postNotificationName:AVAudioSessionRouteChangeNotification
                                object:AVAudioSession.sharedInstance
                              userInfo:@{
                                AVAudioSessionRouteChangeReasonKey :
                                    @(AVAudioSessionRouteChangeReasonOldDeviceUnavailable)
                              }];
              after(0.05, ^{
                interruption(NO, YES);
                after(0.05, ^{
                  if (!check(![command(@"state")[@"isPlaying"] boolValue],
                             @"headphone removal cancels automatic resume"))
                    return;
                  command(@"play");
                  done();
                });
              });
            });
          });
        });
      });
    });
  });
}
static void runChecks(void) {
  documents =
      NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES).firstObject;
  steps = [NSMutableArray array];
  NSMutableData *wave = [NSMutableData dataWithLength:44 + 44100 * 10 * 2];
  unsigned char *bytes = (unsigned char *)wave.mutableBytes;
  memcpy(bytes, "RIFF", 4);
  uint32_t size = (uint32_t)wave.length - 8;
  memcpy(bytes + 4, &size, 4);
  memcpy(bytes + 8, "WAVEfmt ", 8);
  uint32_t fmt = 16;
  memcpy(bytes + 16, &fmt, 4);
  uint16_t pcm = 1, channels = 1, align = 2, bits = 16;
  uint32_t rate = 44100, byteRate = 88200, audioSize = (uint32_t)wave.length - 44;
  memcpy(bytes + 20, &pcm, 2);
  memcpy(bytes + 22, &channels, 2);
  memcpy(bytes + 24, &rate, 4);
  memcpy(bytes + 28, &byteRate, 4);
  memcpy(bytes + 32, &align, 2);
  memcpy(bytes + 34, &bits, 2);
  memcpy(bytes + 36, "data", 4);
  memcpy(bytes + 40, &audioSize, 4);
  int16_t *samples = (int16_t *)(bytes + 44);
  for (int i = 0; i < 441000; i++)
    samples[i] = (int16_t)(sin(i * 2 * M_PI * 440 / 44100) * 500);
  UIGraphicsBeginImageContextWithOptions(CGSizeMake(1024, 1024), YES, 1);
  [UIColor.systemTealColor setFill];
  UIRectFill(CGRectMake(0, 0, 1024, 1024));
  UIImage *cover = UIGraphicsGetImageFromCurrentImageContext();
  UIGraphicsEndImageContext();
  NSString *coverPath = [documents stringByAppendingPathComponent:@"cover.png"];
  [UIImagePNGRepresentation(cover) writeToFile:coverPath atomically:YES];
  NSMutableArray *tracks = [NSMutableArray array];
  for (NSString *identifier in @[ @"a", @"b", @"c" ]) {
    NSString *path =
        [documents stringByAppendingPathComponent:[identifier stringByAppendingString:@".wav"]];
    [wave writeToFile:path atomically:YES];
    [tracks addObject:@{
      @"id" : identifier,
      @"path" : path,
      @"title" : identifier,
      @"artist" : @"Test artist",
      @"album" : @"Test album",
      @"coverPath" : coverPath
    }];
  }
  NSData *fixtureData =
      [NSData dataWithContentsOfFile:[NSBundle.mainBundle pathForResource:@"native-audio-contract"
                                                                   ofType:@"json"]];
  NSArray *cases =
      fixtureData ? [NSJSONSerialization JSONObjectWithData:fixtureData options:0 error:nil] : nil;
  if (!check(cases.count == 25, @"shared command contract fixture loaded"))
    return;
  for (NSDictionary *item in cases) {
    NSMutableDictionary *payload = [item[@"payload"] isKindOfClass:NSDictionary.class]
                                       ? [item[@"payload"] mutableCopy]
                                       : item[@"payload"];
    if ([item[@"valid"] boolValue] && [item[@"action"] isEqual:@"playTrack"])
      payload[@"tracks"] = tracks;
    NSDictionary *response = command(item[@"action"], payload);
    if (!check((response[@"error"] == nil) == [item[@"valid"] boolValue],
               [@"contract: " stringByAppendingString:item[@"name"]]))
      return;
  }
  for (const char *bad : {(const char *)nullptr, "{", "[]", "null", "{\"payload\":{}}"}) {
    if (!check(rawCommand(bad)[@"error"] != nil, @"malformed C ABI input returns an owned error"))
      return;
  }
  command(@"stop");
  command(@"repeat", @{@"mode" : @"off"});
  command(@"volume", @{@"value" : @1});
  NSDictionary *first = command(@"playTrack", @{@"id" : @"a", @"tracks" : tracks});
  if (!check([first[@"isPlaying"] boolValue] && !first[@"error"], @"native audio starts"))
    return;
  NSDictionary *failed = command(
      @"playTrack", @{
        @"id" : @"missing",
        @"tracks" : @[
          @{@"id" : @"missing", @"path" : [documents stringByAppendingPathComponent:@"absent.wav"]}
        ]
      });
  if (!check(failed[@"error"] && [command(@"state")[@"id"] isEqual:@"a"],
             @"failed replacement preserves active track and queue"))
    return;
  after(1.0, ^{
    NSDictionary *info = MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo;
    if (!check([info[MPMediaItemPropertyTitle] isEqual:@"a"] &&
                   [info[MPNowPlayingInfoPropertyPlaybackRate] doubleValue] == 1,
               @"Now Playing publishes actual playing state and title"))
      return;
    MPMediaItemArtwork *art = info[MPMediaItemPropertyArtwork];
    if (!check(art.bounds.size.width == 1024, @"Now Playing retains full-resolution artwork"))
      return;
    double start = CACurrentMediaTime();
    NSDictionary *next = command(@"next");
    double elapsed = (CACurrentMediaTime() - start) * 1000;
    if (!check([next[@"id"] isEqual:@"b"] && [next[@"isPlaying"] boolValue] && elapsed < 100,
               @"prepared next starts within 100ms"))
      return;
    command(@"volume", @{@"value" : @0.4});
    command(@"seek", @{@"time" : @2});
    NSDictionary *paused = command(@"pause");
    if (!check(![paused[@"isPlaying"] boolValue] &&
                   [MPNowPlayingInfoCenter.defaultCenter
                           .nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] doubleValue] == 0,
               @"pause updates system playback rate"))
      return;
    command(@"play");
    if (!check([MPNowPlayingInfoCenter.defaultCenter
                       .nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] doubleValue] == 1,
               @"resume restores system playback rate"))
      return;
    [NSNotificationCenter.defaultCenter
        postNotificationName:AVAudioSessionInterruptionNotification
                      object:AVAudioSession.sharedInstance
                    userInfo:@{
                      AVAudioSessionInterruptionTypeKey : @(AVAudioSessionInterruptionTypeBegan)
                    }];
    after(0.1, ^{
      if (!check(![command(@"state")[@"isPlaying"] boolValue],
                 @"interruption pauses audio and state"))
        return;
      [NSNotificationCenter.defaultCenter
          postNotificationName:AVAudioSessionInterruptionNotification
                        object:AVAudioSession.sharedInstance
                      userInfo:@{
                        AVAudioSessionInterruptionTypeKey : @(AVAudioSessionInterruptionTypeEnded),
                        AVAudioSessionInterruptionOptionKey :
                            @(AVAudioSessionInterruptionOptionShouldResume)
                      }];
      after(0.1, ^{
        if (!check([command(@"state")[@"isPlaying"] boolValue],
                   @"interruption resumes when allowed"))
          return;
        checkInterruptionPolicy(^{
          command(@"seek", @{@"time" : @9.8});
          after(0.8, ^{
            if (!check([latest[@"id"] isEqual:@"c"] && [latest[@"isPlaying"] boolValue],
                       @"native queue advances without JavaScript"))
              return;
            command(@"repeat", @{@"mode" : @"one"});
            command(@"seek", @{@"time" : @9.8});
            after(0.8, ^{
              if (!check([latest[@"id"] isEqual:@"c"] && [latest[@"isPlaying"] boolValue] &&
                             [latest[@"currentTime"] doubleValue] < 2,
                         @"native repeat works without JavaScript"))
                return;
              command(@"queue", @{@"tracks" : tracks});
              command(@"stop");
              if (!check(MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo == nil,
                         @"stop clears system metadata"))
                return;
              finish(
                  @{@"status" : @"passed",
                    @"switchMilliseconds" : @(elapsed),
                    @"steps" : steps});
            });
          });
        });
      });
    });
  });
}
@interface AudioCheckScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end
@implementation AudioCheckScene
- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)options {
  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = [UIViewController new];
  [self.window makeKeyAndVisible];
  after(0.3, ^{
    runChecks();
  });
}
@end
@interface AudioCheckApp : UIResponder <UIApplicationDelegate>
@end
@implementation AudioCheckApp
- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)options {
  return YES;
}
@end
int main(int argc, char **argv) {
  @autoreleasepool {
    return UIApplicationMain(argc, argv, nil, NSStringFromClass(AudioCheckApp.class));
  }
}
