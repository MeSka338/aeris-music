#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <UIKit/UIKit.h>

// Rust copies this UTF-8 snapshot synchronously and emits it to the UI.
extern "C" void aeris_audio_state(const char *json);

@interface AerisAudio : NSObject <AVAudioPlayerDelegate>
@property(nonatomic, strong) NSArray<NSDictionary *> *queue;
@property(nonatomic, strong) AVAudioPlayer *player;
@property(nonatomic, strong) NSMutableDictionary<NSString *, AVAudioPlayer *> *prepared;
@property(nonatomic, strong) NSMutableSet<NSString *> *preparing;
@property(nonatomic, strong) dispatch_queue_t prepareQueue;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) NSString *trackId;
@property(nonatomic, copy) NSString *repeatMode;
@property(nonatomic) float volume;
@property(nonatomic) BOOL muted;
@property(nonatomic) BOOL resumeAfterInterruption;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) NSUInteger snapshotRevision;
@property(nonatomic, copy) NSString *artworkPath;
@property(nonatomic, strong) MPMediaItemArtwork *artwork;
- (NSDictionary *)command:(NSDictionary *)request;
@end

@implementation AerisAudio
- (instancetype)init {
  if ((self = [super init])) {
    self.queue = @[];
    self.prepared = [NSMutableDictionary dictionary];
    self.preparing = [NSMutableSet set];
    self.prepareQueue = dispatch_queue_create("music.aeris.prepare", DISPATCH_QUEUE_SERIAL);
    self.repeatMode = @"off";
    self.volume = 1;
    [UIApplication.sharedApplication beginReceivingRemoteControlEvents];
    MPRemoteCommandCenter *remote = MPRemoteCommandCenter.sharedCommandCenter;
    __weak AerisAudio *weakSelf = self;
    [remote.playCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:@"play" payload:@{}];
    }];
    [remote.pauseCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:@"pause" payload:@{}];
    }];
    [remote.togglePlayPauseCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:weakSelf.player.isPlaying ? @"pause" : @"play" payload:@{}];
    }];
    [remote.nextTrackCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:@"next" payload:@{}];
    }];
    [remote.previousTrackCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:@"previous" payload:@{}];
    }];
    [remote.changePlaybackPositionCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      return [weakSelf remote:@"seek" payload:@{@"time": @(((MPChangePlaybackPositionCommandEvent *)event).positionTime)}];
    }];
    remote.seekForwardCommand.enabled = NO;
    remote.seekBackwardCommand.enabled = NO;
    self.timer = [NSTimer timerWithTimeInterval:0.25 repeats:YES block:^(NSTimer *timer) {
      if (weakSelf.trackId) [weakSelf publish];
    }];
    [NSRunLoop.mainRunLoop addTimer:self.timer forMode:NSRunLoopCommonModes];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(interrupted:) name:AVAudioSessionInterruptionNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(routeChanged:) name:AVAudioSessionRouteChangeNotification object:nil];
  }
  return self;
}
- (MPRemoteCommandHandlerStatus)remote:(NSString *)action payload:(NSDictionary *)payload {
  __block NSDictionary *response;
  void (^run)(void) = ^{ response = [self command:@{@"action": action, @"payload": payload}]; };
  if (NSThread.isMainThread) run(); else dispatch_sync(dispatch_get_main_queue(), run);
  return response[@"error"] ? MPRemoteCommandHandlerStatusCommandFailed : MPRemoteCommandHandlerStatusSuccess;
}
- (NSInteger)index {
  if (!self.trackId) return NSNotFound;
  return [self.queue indexOfObjectPassingTest:^BOOL(NSDictionary *item, NSUInteger idx, BOOL *stop) {
    return [item[@"id"] isEqual:self.trackId];
  }];
}
- (NSDictionary *)track {
  NSInteger index = [self index];
  return index == NSNotFound ? nil : self.queue[index];
}
- (BOOL)activate:(NSError **)error {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  return [session setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault options:0 error:error] && [session setActive:YES error:error];
}
- (AVAudioPlayer *)makePlayer:(NSDictionary *)track error:(NSError **)error {
  AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:track[@"path"]] error:error];
  if (player && ![player prepareToPlay]) return nil;
  return player;
}
- (void)prepareNeighbors {
  NSInteger index = [self index];
  if (index == NSNotFound) return;
  NSMutableSet *wanted = [NSMutableSet set];
  for (NSNumber *number in @[@(index - 1), @(index + 1)]) {
    NSInteger i = number.integerValue;
    if (i < 0 || i >= (NSInteger)self.queue.count) continue;
    NSDictionary *track = self.queue[i];
    NSString *path = track[@"path"];
    [wanted addObject:path];
    if (self.prepared[path] || [self.preparing containsObject:path]) continue;
    [self.preparing addObject:path];
    NSUInteger generation = self.generation;
    dispatch_async(self.prepareQueue, ^{
      NSError *error = nil;
      AVAudioPlayer *player = [self makePlayer:track error:&error];
      dispatch_async(dispatch_get_main_queue(), ^{
        [self.preparing removeObject:path];
        if (generation != self.generation || !player) return;
        player.delegate = self;
        // A rapid skip may have made this track current while it was preparing.
        if (![self.track[@"path"] isEqual:path]) self.prepared[path] = player;
      });
    });
  }
  for (NSString *path in self.prepared.allKeys) if (![wanted containsObject:path]) [self.prepared removeObjectForKey:path];
}
- (BOOL)startTrack:(NSString *)trackId error:(NSError **)error {
  NSDictionary *next = nil;
  for (NSDictionary *track in self.queue) if ([track[@"id"] isEqual:trackId]) { next = track; break; }
  if (!next) return NO;
  if (!self.player.isPlaying && ![self activate:error]) return NO;
  NSString *path = next[@"path"];
  AVAudioPlayer *nextPlayer = self.prepared[path] ?: [self makePlayer:next error:error];
  if (!nextPlayer) return NO;
  nextPlayer.delegate = self;
  nextPlayer.currentTime = 0;
  nextPlayer.volume = self.muted ? 0 : self.volume;
  // Start the prepared decoder before releasing the old one; no WebView reload.
  if (![nextPlayer play]) return NO;
  NSDictionary *oldTrack = self.track;
  AVAudioPlayer *oldPlayer = self.player;
  if (oldPlayer != nextPlayer) [oldPlayer pause];
  [self.prepared removeObjectForKey:path];
  if (oldTrack && oldPlayer && oldPlayer != nextPlayer) self.prepared[oldTrack[@"path"]] = oldPlayer;
  self.player = nextPlayer;
  self.trackId = trackId;
  [self updateNowPlaying];
  [self publish];
  [self prepareNeighbors];
  return YES;
}
- (void)updateNowPlaying {
  NSDictionary *track = self.track;
  MPNowPlayingInfoCenter *center = MPNowPlayingInfoCenter.defaultCenter;
  if (!track) { center.nowPlayingInfo = nil; return; }
  NSString *cover = track[@"coverPath"];
  if (![self.artworkPath isEqual:cover]) {
    self.artworkPath = cover;
    UIImage *image = cover.length ? [UIImage imageWithContentsOfFile:cover] : nil;
    self.artwork = image ? [[MPMediaItemArtwork alloc] initWithBoundsSize:image.size requestHandler:^UIImage *(CGSize size) { return image; }] : nil;
  }
  NSMutableDictionary *info = [@{
    MPMediaItemPropertyTitle: track[@"title"] ?: @"",
    MPMediaItemPropertyArtist: track[@"artist"] ?: @"",
    MPMediaItemPropertyAlbumTitle: track[@"album"] ?: @"",
    MPMediaItemPropertyPlaybackDuration: @(self.player.duration),
    MPNowPlayingInfoPropertyElapsedPlaybackTime: @(self.player.currentTime),
    MPNowPlayingInfoPropertyPlaybackRate: @(self.player.isPlaying ? 1 : 0),
    MPNowPlayingInfoPropertyDefaultPlaybackRate: @1,
    MPNowPlayingInfoPropertyMediaType: @(MPNowPlayingInfoMediaTypeAudio),
    MPNowPlayingInfoPropertyIsLiveStream: @NO,
    MPNowPlayingInfoPropertyExternalContentIdentifier: self.trackId
  } mutableCopy];
  if (self.artwork) info[MPMediaItemPropertyArtwork] = self.artwork;
  center.nowPlayingInfo = info;
  NSInteger index = [self index];
  MPRemoteCommandCenter *remote = MPRemoteCommandCenter.sharedCommandCenter;
  remote.nextTrackCommand.enabled = index != NSNotFound && index + 1 < (NSInteger)self.queue.count;
  remote.previousTrackCommand.enabled = index != NSNotFound && index > 0;
  remote.changePlaybackPositionCommand.enabled = self.player.duration > 0;
}
- (NSDictionary *)snapshot {
  return @{@"revision": @(++self.snapshotRevision), @"id": self.trackId ?: NSNull.null, @"isPlaying": @(self.player.isPlaying),
    @"currentTime": @(self.player.currentTime), @"duration": @(self.player.duration),
    @"volume": @(self.volume), @"isMuted": @(self.muted), @"repeatMode": self.repeatMode};
}
- (void)publish {
  NSData *data = [NSJSONSerialization dataWithJSONObject:[self snapshot] options:0 error:nil];
  NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  aeris_audio_state(json.UTF8String);
}
- (NSDictionary *)command:(NSDictionary *)request {
  NSString *action = request[@"action"];
  NSDictionary *payload = request[@"payload"] ?: @{};
  NSError *error = nil;
  if ([action isEqual:@"playTrack"]) {
    if (payload[@"tracks"] && ![self.queue isEqualToArray:payload[@"tracks"]]) { self.queue = payload[@"tracks"]; self.generation++; }
    if (![self startTrack:payload[@"id"] error:&error]) return @{@"error": error.localizedDescription ?: @"Не удалось воспроизвести файл"};
  } else if ([action isEqual:@"next"] || [action isEqual:@"previous"]) {
    NSInteger index = [self index];
    if (index == NSNotFound) return [self snapshot];
    NSInteger next = index + ([action isEqual:@"next"] ? 1 : -1);
    if (index != NSNotFound && next >= 0 && next < (NSInteger)self.queue.count &&
      ![self startTrack:self.queue[next][@"id"] error:&error]) return @{@"error": error.localizedDescription ?: @"Не удалось воспроизвести файл"};
  } else if ([action isEqual:@"play"]) {
    if (self.player && (![self activate:&error] || ![self.player play])) return @{@"error": error.localizedDescription ?: @"Не удалось начать воспроизведение"};
  } else if ([action isEqual:@"pause"]) [self.player pause];
  else if ([action isEqual:@"seek"]) self.player.currentTime = MAX(0, MIN(self.player.duration, [payload[@"time"] doubleValue]));
  else if ([action isEqual:@"volume"]) { self.volume = MAX(0, MIN(1, [payload[@"value"] floatValue])); self.player.volume = self.muted ? 0 : self.volume; }
  else if ([action isEqual:@"mute"]) { self.muted = !self.muted; self.player.volume = self.muted ? 0 : self.volume; }
  else if ([action isEqual:@"repeat"]) self.repeatMode = [payload[@"mode"] isEqual:@"one"] ? @"one" : @"off";
  else if ([action isEqual:@"queue"]) {
    if (![self.queue isEqualToArray:payload[@"tracks"]]) { self.queue = payload[@"tracks"] ?: @[]; self.generation++; }
    if (self.trackId && !self.track) { [self.player stop]; self.player = nil; self.trackId = nil; }
    [self prepareNeighbors];
  } else if ([action isEqual:@"stop"]) {
    [self.player stop]; self.player = nil; self.trackId = nil; self.queue = @[];
    self.generation++; [self.prepared removeAllObjects];
    [AVAudioSession.sharedInstance setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
  } else if (![action isEqual:@"state"]) return @{@"error": @"Unknown audio action"};
  [self updateNowPlaying];
  [self publish];
  return [self snapshot];
}
- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
  if (player != self.player) return;
  if ([self.repeatMode isEqual:@"one"]) { self.player.currentTime = 0; [self.player play]; }
  else { [self command:@{@"action": @"next"}]; }
  [self updateNowPlaying]; [self publish];
}
- (void)interrupted:(NSNotification *)notification {
  dispatch_async(dispatch_get_main_queue(), ^{
    if ([notification.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] == AVAudioSessionInterruptionTypeBegan) {
      self.resumeAfterInterruption = self.player.isPlaying;
      [self.player pause];
    } else if (self.resumeAfterInterruption && ([notification.userInfo[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue] & AVAudioSessionInterruptionOptionShouldResume)) {
      [self command:@{@"action": @"play"}];
      self.resumeAfterInterruption = NO;
    }
    [self updateNowPlaying]; [self publish];
  });
}
- (void)routeChanged:(NSNotification *)notification {
  if ([notification.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue] == AVAudioSessionRouteChangeReasonOldDeviceUnavailable)
    dispatch_async(dispatch_get_main_queue(), ^{ [self command:@{@"action": @"pause"}]; });
}
@end

// Called by Rust on the main queue. The caller frees the returned UTF-8 string.
extern "C" char *aeris_audio_command(const char *json) {
  static AerisAudio *audio;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ audio = [AerisAudio new]; });
  @try {
    NSDictionary *request = [NSJSONSerialization JSONObjectWithData:[[NSString stringWithUTF8String:json] dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    NSDictionary *response = [audio command:request];
    NSData *data = [NSJSONSerialization dataWithJSONObject:response options:0 error:nil];
    return strdup([[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] UTF8String]);
  } @catch (NSException *exception) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"error": exception.reason ?: @"Native audio error"} options:0 error:nil];
    return strdup([[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] UTF8String]);
  }
}
extern "C" void aeris_audio_free(char *value) { free(value); }
