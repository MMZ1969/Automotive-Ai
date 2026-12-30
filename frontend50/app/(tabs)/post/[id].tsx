import ImageLightbox from "@components/ImageLightbox";
import MechanicBadge, { mechanicTier, TIER_STYLE } from "@components/MechanicBadge";
import { useAuth } from "@context/AuthContext";
import { useTheme } from "@context/ThemeContext";
import api from "@lib/api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert,
  FlatList, Image, KeyboardAvoidingView,
  Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View
} from "react-native";
import CheckeredFlag from "../../../components/CheckeredFlag";
import RichText from "../../../components/RichText";

export default function PostDetail() {
  const { id } = useLocalSearchParams();
  const { user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const [post, setPost] = useState<any>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [saving, setSaving] = useState(false);
  // null = the edit modal is editing the post; otherwise the comment/reply being edited.
  const [editingComment, setEditingComment] = useState<any>(null);
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [replyText, setReplyText] = useState("");
  const [submittingReply, setSubmittingReply] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const { width: screenWidth } = useWindowDimensions(); // live: iOS 27 apps are resizable
  const carouselWidth = screenWidth - 32 - 32; // matches the card's outer margin(16) + padding(16) on each side
  const replyInputRef = useRef<TextInput>(null);
  const [lightboxVisible, setLightboxVisible] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const openLightbox = (images: string[], index: number) => {
    setLightboxImages(images);
    setLightboxIndex(index);
    setLightboxVisible(true);
  };

  const fetchPost = async () => {
    setLoading(true);
    setPost(null);
    try {
      const res = await api.get(`/api/posts/${id}`);
      setPost(res.data);
    } catch (err) {
      console.error("FETCH POST ERROR:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchPost(); }, [id]);

  const handleComment = async () => {
    if (!comment.trim()) return;
    try {
      setSubmitting(true);
      await api.post(`/api/posts/${id}/comments`, { content: comment });
      setComment(""); fetchPost();
    } catch (err: any) {
      console.error("COMMENT ERROR:", err);
      Alert.alert("Couldn't post", err?.response?.data?.error || "Please try again.");
    }
    finally { setSubmitting(false); }
  };

  const handleReply = async () => {
    if (!replyText.trim() || !replyingTo) return;
    try {
      setSubmittingReply(true);
      await api.post(`/api/posts/${id}/comments/${replyingTo.id}/reply`, { content: replyText });
      setReplyText(""); setReplyingTo(null); fetchPost();
    } catch (err: any) {
      console.error("REPLY ERROR:", err);
      Alert.alert("Couldn't post", err?.response?.data?.error || "Please try again.");
    }
    finally { setSubmittingReply(false); }
  };

  // Optimistically toggle a comment/reply like in local state, same pattern
  // used for post likes in feed.tsx — instant visual feedback instead of
  // waiting on a full fetchPost() refetch.
  const handleCommentLike = async (commentId: number) => {
    const targetComment = post?.comments?.find((c: any) => c.id === commentId);
    const alreadyLiked = targetComment?.likes?.some((l: any) => l.userId === user?.id);

    setPost((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        comments: prev.comments.map((c: any) => {
          if (c.id !== commentId) return c;
          if (alreadyLiked) {
            return { ...c, likes: (c.likes || []).filter((l: any) => l.userId !== user?.id) };
          }
          return { ...c, likes: [...(c.likes || []), { userId: user?.id }] };
        }),
      };
    });

    try {
      await api.post(`/api/posts/${id}/comments/${commentId}/like`);
    } catch (err) {
      console.error("COMMENT LIKE ERROR:", err);
      // Revert on failure
      setPost((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          comments: prev.comments.map((c: any) => {
            if (c.id !== commentId) return c;
            if (alreadyLiked) {
              return { ...c, likes: [...(c.likes || []), { userId: user?.id }] };
            }
            return { ...c, likes: (c.likes || []).filter((l: any) => l.userId !== user?.id) };
          }),
        };
      });
    }
  };

  // Delete a comment or reply. isReply tells us whether to also strip
  // child replies from local state (mirrors the backend's cascade delete
  // for top-level comments).
  const handleDeleteComment = (commentId: number, isReply: boolean) => {
    Alert.alert("Delete Comment", "Are you sure? This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        const previousPost = post;
        setPost((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            comments: prev.comments.filter((c: any) =>
              c.id !== commentId && (isReply || c.parentId !== commentId)
            ),
          };
        });
        try {
          await api.delete(`/api/posts/${id}/comments/${commentId}`);
        } catch (err) {
          console.error("DELETE COMMENT ERROR:", err);
          setPost(previousPost); // revert on failure
          Alert.alert("Error", "Could not delete comment. Try again.");
        }
      }},
    ]);
  };

  const handleDelete = async () => {
    Alert.alert("Delete Post", "Are you sure? This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try { await api.delete(`/api/posts/${id}`); router.push("/(tabs)/feed"); }
        catch { Alert.alert("Error", "Could not delete post. Try again."); }
      }},
    ]);
  };

  const handleEdit = () => { setEditingComment(null); setEditContent(post?.content || ""); setEditModalVisible(true); };

  const handleEditComment = (c: any) => { setEditingComment(c); setEditContent(c.content || ""); setEditModalVisible(true); };

  const handleSaveEdit = async () => {
    if (!editContent.trim()) return;
    if (editingComment) {
      const target = editingComment;
      try {
        setSaving(true);
        const res = await api.put(`/api/posts/${id}/comments/${target.id}`, { content: editContent });
        setPost((prev: any) => prev && ({
          ...prev,
          comments: prev.comments.map((c: any) =>
            c.id === target.id ? { ...c, content: res.data?.content ?? editContent, editedAt: res.data?.editedAt ?? c.editedAt } : c
          ),
        }));
        setEditModalVisible(false);
        setEditingComment(null);
      } catch (err: any) {
        Alert.alert("Error", err?.response?.data?.error || "Could not update comment. Try again.");
      } finally { setSaving(false); }
      return;
    }
    try {
      setSaving(true);
      await api.put(`/api/posts/${id}`, { content: editContent });
      setEditModalVisible(false); fetchPost();
      Alert.alert("✅ Post updated!");
    } catch (err: any) { Alert.alert("Error", err?.response?.data?.error || "Could not update post. Try again."); }
    finally { setSaving(false); }
  };

  const handleReport = () => {
    Alert.alert("Report Post", "Why are you reporting this post?", [
      { text: "Spam", onPress: () => submitReport("Spam") },
      { text: "Inappropriate Content", onPress: () => submitReport("Inappropriate Content") },
      { text: "Harassment", onPress: () => submitReport("Harassment") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const submitReport = async (reason: string) => {
    try {
      await api.post(`/api/posts/${id}/report`, { reason });
      Alert.alert("✅ Reported", "Thank you. We'll review this post within 24 hours.");
    } catch (err: any) {
      Alert.alert(err?.response?.status === 400 ? "Already Reported" : "Error",
        err?.response?.status === 400 ? "You've already reported this post." : "Could not submit report. Try again.");
    }
  };

  // Comments and replies (1.0.36). Android shows at most 3 buttons, so Cancel
  // is iOS only there; tapping outside closes it (cancelable).
  const handleReportComment = (commentId: number) => {
    Alert.alert("Report Comment", "Why are you reporting this comment?", [
      { text: "Spam", onPress: () => submitCommentReport(commentId, "Spam") },
      { text: "Inappropriate Content", onPress: () => submitCommentReport(commentId, "Inappropriate Content") },
      { text: "Harassment", onPress: () => submitCommentReport(commentId, "Harassment") },
      { text: "Cancel", style: "cancel" },
    ], { cancelable: true });
  };

  const submitCommentReport = async (commentId: number, reason: string) => {
    try {
      await api.post(`/api/posts/${id}/comments/${commentId}/report`, { reason });
      Alert.alert("✅ Reported", "Thank you. We'll review this comment within 24 hours.");
    } catch (err: any) {
      Alert.alert("Not sent", err?.response?.data?.error || "Could not submit report. Try again.");
    }
  };

  const topLevelComments = post?.comments?.filter((c: any) => !c.parentId) || [];
  const getReplies = (commentId: number) => post?.comments?.filter((c: any) => c.parentId === commentId) || [];

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator color={colors.blue} size="large" />
      </View>
    );
  }

  const isMyPost = post?.user?.id === user?.id;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>

      {/* PHOTO ZOOM LIGHTBOX */}
      <ImageLightbox
        visible={lightboxVisible}
        images={lightboxImages}
        initialIndex={lightboxIndex}
        onClose={() => setLightboxVisible(false)}
      />

      {/* EDIT MODAL */}
      <Modal visible={editModalVisible} transparent animationType="slide" onRequestClose={() => setEditModalVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
          <TouchableOpacity style={{ flex: 1, backgroundColor: "#00000088" }} onPress={() => setEditModalVisible(false)} />
          <ScrollView style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20 }} contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: "900", marginBottom: 16 }}>
              {editingComment ? (editingComment.parentId ? "✏️ Edit Reply" : "✏️ Edit Comment") : "✏️ Edit Post"}
            </Text>
            <TextInput
              value={editContent} onChangeText={setEditContent} multiline autoFocus
              placeholder={editingComment ? "Your comment" : "What's on your mind?"} placeholderTextColor={colors.textMuted}
              style={{ backgroundColor: colors.background, color: colors.text, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.blue, fontSize: 15, lineHeight: 22, minHeight: 120, textAlignVertical: "top", marginBottom: 16 }}
            />
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 30 }}>
              <TouchableOpacity onPress={() => setEditModalVisible(false)} style={{ flex: 1, backgroundColor: colors.border, padding: 14, borderRadius: 12, alignItems: "center" }}>
                <Text style={{ color: colors.text, fontWeight: "700" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveEdit} disabled={saving || !editContent.trim()} style={{ flex: 1, backgroundColor: saving || !editContent.trim() ? colors.border : colors.blue, padding: 14, borderRadius: 12, alignItems: "center" }}>
                <Text style={{ color: "white", fontWeight: "700" }}>{saving ? "Saving..." : "Save"}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* HEADER */}
      <View style={{ paddingTop: 60, paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={{ color: colors.blue, fontSize: 16 }}>← Back</Text>
          </TouchableOpacity>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: "900" }}>Post</Text>
        </View>
        {isMyPost ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity onPress={handleEdit} style={{ backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.blue + "44" }}>
              <Text style={{ color: colors.blue, fontSize: 13, fontWeight: "700" }}>✏️ Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleDelete} style={{ backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: "#ef444444" }}>
              <Text style={{ color: "#ef4444", fontSize: 13, fontWeight: "700" }}>🗑️ Delete</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity onPress={handleReport} style={{ backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: "700" }}>🚩 Report</Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        data={topLevelComments}
        keyExtractor={(item) => item.id.toString()}
        keyboardShouldPersistTaps="handled"
        extraData={{ replyingTo, replyText, submittingReply }}
        ListHeaderComponent={
          <View>
            <View style={{ backgroundColor: colors.card, margin: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16 }}>
              {/* POST TYPE BADGE */}
              <View style={{ alignSelf: "flex-start", backgroundColor: post?.postType === "QUESTION" ? "#1e3a8a" : post?.postType === "SERVICE" ? "#78350f" : post?.postType === "BEFORE_AFTER" ? "#991b1b" : "#5b21b6", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, marginBottom: 12 }}>
                <Text style={{ color: "white", fontSize: 11, fontWeight: "600" }}>
                  {post?.postType === "QUESTION" ? "🔧 Question" : post?.postType === "SERVICE" ? "🏁 Service" : post?.postType === "BEFORE_AFTER" ? "📸 Before/After" : "🚗 Vanity"}
                </Text>
              </View>

              {/* POST AUTHOR */}
              <TouchableOpacity onPress={() => router.push(`/(tabs)/user/${post?.user?.id}`)} style={{ flexDirection: "row", alignItems: "center", marginBottom: 12, gap: 10 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.border, justifyContent: "center", alignItems: "center", borderWidth: 2, borderColor: post?.user?.role === "MECHANIC" ? colors.blue : colors.green, overflow: "hidden" }}>
                  {post?.user?.profilePhoto ? (
                    <Image source={{ uri: post.user.profilePhoto }} style={{ width: 44, height: 44, borderRadius: 22 }} />
                  ) : (
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 18 }}>{post?.user?.name?.[0]?.toUpperCase() || "?"}</Text>
                  )}
                </View>
                <View>
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>{post?.user?.name || "Anonymous"}</Text>
                    {post?.user?.role === "MECHANIC" && post?.user?.isVerified ? (
                      <MechanicBadge user={post?.user} />
                    ) : (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: post?.user?.role === "MECHANIC" ? "#1e3a8a" : "#064e3b", borderWidth: 1, borderColor: post?.user?.role === "MECHANIC" ? colors.blue : colors.green }}>
                        <Text style={{ color: "white", fontSize: 10, fontWeight: "700" }}>{post?.user?.role === "MECHANIC" ? "🔧 Mechanic" : "🔧 DIYer"}</Text>
                      </View>
                    )}
                  </View>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginLeft: "auto" }}>{new Date(post?.createdAt).toLocaleDateString()}</Text>
              </TouchableOpacity>

              <RichText
                text={post?.content}
                colors={colors}
                baseStyle={{ color: colors.text, fontSize: 16, lineHeight: 24, marginBottom: 12 }}
                onHashtagPress={(tag) => router.push({ pathname: "/(tabs)/feed", params: { hashtag: tag } })}
              />

              {(() => {
  const images = post?.imageUrls?.length > 0 ? post.imageUrls : (post?.imageUrl ? [post.imageUrl] : []);
  if (images.length === 0) return null;

  if (images.length === 1) {
    return (
      <TouchableOpacity onPress={() => openLightbox(images, 0)} activeOpacity={0.85}>
        <Image source={{ uri: images[0] }} style={{ width: "100%", height: 250, borderRadius: 12, marginBottom: 12 }} resizeMode="cover" />
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ marginBottom: 12 }}>
      <FlatList
        data={images}
        keyExtractor={(_, index) => index.toString()}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => {
          const index = Math.round(e.nativeEvent.contentOffset.x / carouselWidth);
          setActiveImageIndex(index);
        }}
        renderItem={({ item, index }) => (
          <TouchableOpacity onPress={() => openLightbox(images, index)} activeOpacity={0.85}>
            <Image source={{ uri: item }} style={{ width: carouselWidth, height: 250, borderRadius: 12 }} resizeMode="cover" />
          </TouchableOpacity>
        )}
      />
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 8 }}>
        {images.map((_, index) => (
          <View
            key={index}
            style={{
              width: 6, height: 6, borderRadius: 3,
              backgroundColor: index === activeImageIndex ? colors.blue : colors.border,
            }}
          />
        ))}
      </View>
    </View>
  );
})()}

              {post?.postType === "BEFORE_AFTER" && post?.beforeImageUrl && post?.afterImageUrl && (
                <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>
                  <TouchableOpacity onPress={() => openLightbox([post.beforeImageUrl, post.afterImageUrl], 0)} style={{ flex: 1, borderRadius: 10, overflow: "hidden" }} activeOpacity={0.85}>
                    <Image source={{ uri: post.beforeImageUrl }} style={{ width: "100%", height: 180 }} resizeMode="cover" />
                    <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(220,38,38,0.7)", padding: 5, alignItems: "center" }}>
                      <Text style={{ color: "white", fontSize: 11, fontWeight: "700", letterSpacing: 1 }}>BEFORE</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openLightbox([post.beforeImageUrl, post.afterImageUrl], 1)} style={{ flex: 1, borderRadius: 10, overflow: "hidden" }} activeOpacity={0.85}>
                    <Image source={{ uri: post.afterImageUrl }} style={{ width: "100%", height: 180 }} resizeMode="cover" />
                    <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(16,185,129,0.6)", padding: 5, alignItems: "center" }}>
                      <Text style={{ color: "white", fontSize: 11, fontWeight: "700", letterSpacing: 1 }}>AFTER</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              )}

              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                <CheckeredFlag active={!!post?.likes?.some((l: any) => l.userId === user?.id)} size={18} activeColor={colors.green} inactiveColor={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{post?.likes?.length || 0}</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 14, marginLeft: 12 }}>💬 {post?.comments?.length || 0} comments</Text>
              </View>
            </View>

            <Text style={{ color: colors.textSecondary, fontSize: 14, paddingHorizontal: 20, marginBottom: 8 }}>
              {topLevelComments.length} Comment{topLevelComments.length !== 1 ? "s" : ""}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={{ alignItems: "center", marginTop: 40 }}>
            <Text style={{ color: colors.textMuted, fontSize: 15 }}>No comments yet. Be the first!</Text>
          </View>
        }
        renderItem={({ item }) => {
          const replies = getReplies(item.id);
          const isReplying = replyingTo?.id === item.id;
          const commentLiked = item.likes?.some((l: any) => l.userId === user?.id);
          return (
            <View style={{ marginHorizontal: 16, marginBottom: 10 }}>
              <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14 }}>
                <TouchableOpacity onPress={() => router.push(`/(tabs)/user/${item.user?.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.border, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: item.user?.role === "MECHANIC" ? colors.blue : colors.green }}>
                    <Text style={{ color: colors.text, fontSize: 12, fontWeight: "700" }}>{item.user?.name?.[0]?.toUpperCase() || "?"}</Text>
                  </View>
                  <Text style={{ color: colors.blue, fontWeight: "700" }}>{item.user?.name || "Anonymous"}</Text>
                  <MechanicBadge user={item.user} size="sm" />
                  <Text style={{ color: colors.textMuted, fontSize: 11, marginLeft: "auto" }}>{new Date(item.createdAt).toLocaleDateString()}{item.editedAt ? " · edited" : ""}</Text>
                </TouchableOpacity>
                <RichText
                  text={item.content}
                  colors={colors}
                  baseStyle={{ color: colors.text, fontSize: 14, paddingLeft: 36, marginBottom: 8 }}
                  onHashtagPress={(tag) => router.push({ pathname: "/(tabs)/feed", params: { hashtag: tag } })}
                />
                <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingLeft: 36 }}>
                  <TouchableOpacity onPress={() => handleCommentLike(item.id)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <CheckeredFlag active={!!commentLiked} size={15} activeColor={colors.green} inactiveColor={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "600" }}>{item.likes?.length || 0}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { setReplyingTo(isReplying ? null : item); setReplyText(""); setTimeout(() => replyInputRef.current?.focus(), 100); }}>
                    <Text style={{ color: isReplying ? "#ef4444" : colors.textMuted, fontSize: 12, fontWeight: "700" }}>
                      {isReplying ? "✕ Cancel" : `💬 Reply${replies.length > 0 ? ` (${replies.length})` : ""}`}
                    </Text>
                  </TouchableOpacity>
                  {item.user?.id !== user?.id && (
                    <TouchableOpacity onPress={() => handleReportComment(item.id)}>
                      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "700" }}>🚩 Report</Text>
                    </TouchableOpacity>
                  )}
                  {item.user?.id === user?.id && (
                    <TouchableOpacity onPress={() => handleEditComment(item)}>
                      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "700" }}>✏️ Edit</Text>
                    </TouchableOpacity>
                  )}
                  {item.user?.id === user?.id && (
                    <TouchableOpacity onPress={() => handleDeleteComment(item.id, false)}>
                      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "700" }}>🗑️ Delete</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {replies.length > 0 && (
                <View style={{ marginLeft: 24, marginTop: 6 }}>
                  {replies.map((reply: any) => {
                    const replyLiked = reply.likes?.some((l: any) => l.userId === user?.id);
                    return (
                      <View key={reply.id} style={{ backgroundColor: colors.background, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12, marginBottom: 6 }}>
                        <TouchableOpacity onPress={() => router.push(`/(tabs)/user/${reply.user?.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors.border, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: reply.user?.role === "MECHANIC" ? colors.blue : colors.green }}>
                            <Text style={{ color: colors.text, fontSize: 10, fontWeight: "700" }}>{reply.user?.name?.[0]?.toUpperCase() || "?"}</Text>
                          </View>
                          <Text style={{ color: colors.blue, fontWeight: "700", fontSize: 13 }}>{reply.user?.name || "Anonymous"}</Text>
                          <MechanicBadge user={reply.user} size="xs" />
                          <Text style={{ color: colors.textMuted, fontSize: 10, marginLeft: "auto" }}>{new Date(reply.createdAt).toLocaleDateString()}{reply.editedAt ? " · edited" : ""}</Text>
                        </TouchableOpacity>
                        <RichText
                          text={reply.content}
                          colors={colors}
                          baseStyle={{ color: colors.text, fontSize: 13, paddingLeft: 30 }}
                          onHashtagPress={(tag) => router.push({ pathname: "/(tabs)/feed", params: { hashtag: tag } })}
                        />
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingLeft: 30, marginTop: 6 }}>
                          <TouchableOpacity onPress={() => handleCommentLike(reply.id)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <Text style={{ fontSize: 12 }}>{replyLiked ? "❤️" : "🤍"}</Text>
                            <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "600" }}>{reply.likes?.length || 0}</Text>
                          </TouchableOpacity>
                          {reply.user?.id !== user?.id && (
                            <TouchableOpacity onPress={() => handleReportComment(reply.id)}>
                              <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "700" }}>🚩 Report</Text>
                            </TouchableOpacity>
                          )}
                          {reply.user?.id === user?.id && (
                            <TouchableOpacity onPress={() => handleEditComment(reply)}>
                              <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "700" }}>✏️ Edit</Text>
                            </TouchableOpacity>
                          )}
                          {reply.user?.id === user?.id && (
                            <TouchableOpacity onPress={() => handleDeleteComment(reply.id, true)}>
                              <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "700" }}>🗑️ Delete</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {isReplying && (
                <View style={{ marginLeft: 24, marginTop: 6, flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <TextInput
                    ref={replyInputRef} value={replyText} onChangeText={setReplyText}
                    placeholder={`Reply to ${item.user?.name}...`} placeholderTextColor={colors.textMuted}
                    style={{ flex: 1, backgroundColor: colors.background, color: colors.text, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.blue + "44", fontSize: 14 }}
                  />
                  <TouchableOpacity onPress={handleReply} disabled={submittingReply || !replyText.trim()} style={{ backgroundColor: submittingReply || !replyText.trim() ? colors.border : colors.blue, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16 }}>
                    <Text style={{ color: "white", fontWeight: "700", fontSize: 13 }}>{submittingReply ? "..." : "Send"}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
      />

      {/* MAIN COMMENT INPUT */}
      <View style={{ flexDirection: "row", padding: 16, borderTopWidth: 1, borderTopColor: colors.border, gap: 10, alignItems: "center" }}>
        <TextInput
          value={comment} onChangeText={setComment} placeholder="Add a comment..."
          placeholderTextColor={colors.textMuted}
          style={{ flex: 1, backgroundColor: colors.card, color: colors.text, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border }}
        />
        <TouchableOpacity onPress={handleComment} disabled={submitting || !comment.trim()} style={{ backgroundColor: submitting || !comment.trim() ? colors.border : colors.blue, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 }}>
          <Text style={{ color: "white", fontWeight: "700" }}>Post</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
